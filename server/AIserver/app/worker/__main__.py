"""The offline worker (S3.0c): ONE process, models loaded once (AIserver single-worker rule).

    python -m app.worker                 # loop: scan for finished segments, process the oldest job, repeat
    python -m app.worker --drain         # process until the queue is empty and no newest segment is held
                                         # back by the size check (SEGMENT_QUIET_SECONDS), then exit
    python -m app.worker --fixture-truth <truth.json>   # regression only: replay synthetic ground truth

Env: DB_* (the server-PC MySQL), RECORDINGS_DIR, CLIPS_DIR, PPE_BACKEND (openvino default | pytorch), MODEL_PATH
(./models/ppe_openvino_model | ./models/ppe.pt), APP_TZ, DETECTION_LEAD_MINUTES, PROCESS_FPS, SEGMENT_QUIET_SECONDS,
WORKER_WINDOW (R-28: e.g. 19:00-06:00; outside it the worker exits cleanly, a running job is finished). A crash leaves the job 'processing'; the next start queues it again.
"""
from __future__ import annotations

import argparse
import logging
import os
import time
import traceback

from dotenv import load_dotenv

load_dotenv()

from app.worker import jobs, nightwindow, status, watcher, windows  # noqa: E402
from app.worker.process import Peak, process_job  # noqa: E402
from app.worker.scanpace import ScanPacer  # noqa: E402

logger = logging.getLogger("safewatch.worker")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--drain", action="store_true", help="exit when no job is left")
    ap.add_argument("--fixture-truth", help="replay this synthetic ground truth instead of the models")
    ap.add_argument("--no-scan", action="store_true", help="only process jobs already queued")
    ap.add_argument("--poll", type=float, default=15.0)
    a = ap.parse_args()
    # R-28: WORKER_WINDOW (e.g. 19:00-06:00, APP_TZ) = run only at night on the guest PC; refuse a malformed value
    window = os.getenv("WORKER_WINDOW")
    try:
        nightwindow.parse(window)
    except ValueError as e:
        logger.error(str(e))
        return 2

    def now_minute() -> int:
        t = windows.wall_clock(time.time())
        return t.hour * 60 + t.minute

    if not nightwindow.inside(window, now_minute()):
        logger.info(f"outside WORKER_WINDOW {window}: opens in {nightwindow.minutes_until_start(window, now_minute())} min; "
                    "not starting")
        return 0

    peak = Peak()
    t = time.perf_counter()
    if a.fixture_truth:
        from app.worker.engines import FixtureEngines
        engines = FixtureEngines(a.fixture_truth)
    else:
        from app.worker.engines import RealEngines
        engines = RealEngines()
    logger.info(f"engines '{engines.name}' loaded in {time.perf_counter() - t:.1f} s, RSS {peak.sample()} MB")
    backend, model = status.engines_identity(engines)
    hb = status.Heartbeat(engines.name, status.effective_config(engines.name, backend, model)).start()
    try:
        n = jobs.requeue_stale(hb.id)
        if n:
            logger.info(f"re-queued {n} job(s) left 'processing' by a previous run")
        hb.set("idle")
        last_orphan_check = time.monotonic()   # requeue_stale just ran
        # 2026-11-18: paced + guarded (scanpace.py). A scan per job cost ~30 s on a share of tiny segments, and one
        # failed scan (SMB share dropped) killed the worker. A hung scan exits 4 so the run script restarts it.
        pacer = ScanPacer(watcher.scan, interval_s=float(os.getenv("SCAN_INTERVAL_S", "60")),
                          timeout_s=float(os.getenv("SCAN_TIMEOUT_S", "300")))
        while True:
            if not nightwindow.inside(window, now_minute()):   # checked between jobs: a running job is finished
                logger.info(f"WORKER_WINDOW {window} closed: exiting cleanly (queued jobs wait for the next night)")
                return 0
            if not a.no_scan and pacer.run() == "hung":
                logger.error("exiting 4 so the run script restarts the worker with fresh share connections")
                return 4
            # shared queue: pick up jobs orphaned by the OTHER worker dying (it may never restart to requeue them)
            if jobs.shared_queue() and time.monotonic() - last_orphan_check >= jobs.LIVE_S:
                last_orphan_check = time.monotonic()
                try:
                    n = jobs.requeue_orphans()
                    if n:
                        logger.info(f"re-queued {n} orphaned job(s) (no live worker holds them)")
                except Exception as e:   # a DB blip must not stop the worker; the next check retries
                    logger.warning(f"orphan check failed: {type(e).__name__}: {e}")
            job = jobs.claim()
            if job is None:
                if a.drain and not watcher.waiting():   # a held newest segment may still finish: wait for it
                    logger.info("queue empty")
                    return 0
                time.sleep(a.poll)
                continue
            hb.set("processing", job["id"])
            try:
                s = process_job(job, engines, peak)
                jobs.finish(job["id"], events=s["events"], frames=s["frames"], ms=s["ms"], rss_mb=s["rss_mb"])
                logger.info(f"job {job['id']} done: {s}")
            except Exception as e:
                logger.error(f"job {job['id']} failed: {e}\n{traceback.format_exc()}")
                jobs.fail(job["id"], f"{type(e).__name__}: {e}")
            hb.set("idle")
    finally:   # clean exit, Ctrl+C or a crash in the loop: say so (a kill -9 just goes quiet -> "not responding")
        hb.stop()


if __name__ == "__main__":
    raise SystemExit(main())
