"""Watcher (S3.0b): scan RECORDINGS_DIR for FINISHED MediaMTX segments and enqueue them.

Each finished segment is attributed to the class window it overlaps most (R-10 lead, R-11 clipping,
same rules as APIserver's recorder, see windows.py) -> state 'queued'; outside every window -> 'skipped'
(R-9, kept for audit, never processed). Already-known segments are left alone, so scanning is idempotent.

    python -m app.worker.watcher --once        # one scan, print what was enqueued
The worker (python -m app.worker) runs scan() itself between jobs.
"""
from __future__ import annotations

import argparse
import logging
import os
import time
from pathlib import Path

from app.worker import jobs, segments

logger = logging.getLogger("safewatch.watcher")

RECORDINGS_DIR = os.getenv("RECORDINGS_DIR", "D:/SafeWatchData/media/recordings")
# Seconds without a write before the NEWEST segment of a camera counts as finished (the path stopped
# recording). MediaMTX writes a part every second while recording (recordPartDuration 1 s default).
SEGMENT_QUIET_SECONDS = float(os.getenv("SEGMENT_QUIET_SECONDS", "30"))
SEGMENT_TZ = os.getenv("SEGMENT_TZ", os.getenv("APP_TZ", "Asia/Manila"))

# The newest segment must ALSO keep its size for quiet_s on this process's own clock: over SMB the mtime
# comes from the recorder PC's clock (R-28), so the mtime rule alone trusts two clocks to agree.
_clock = time.monotonic
_hold = segments.SizeHold()
_waiting = 0


def waiting() -> int:
    """Newest segments the last scan held back (maybe still being written). `--drain` waits for them."""
    return _waiting


def scan(root: str | Path = RECORDINGS_DIR, now_epoch: float | None = None,
         quiet_s: float = SEGMENT_QUIET_SECONDS) -> list[dict]:
    """One pass. Returns the rows it inserted (queued + skipped)."""
    global _waiting
    root = Path(root)
    now_epoch = time.time() if now_epoch is None else now_epoch
    if not root.is_dir():
        logger.warning(f"RECORDINGS_DIR {root} does not exist")
        return []
    day_cache: dict[str, list[dict]] = {}
    new_rows = []
    newest: set[str] = set()
    held = 0
    mine = jobs.my_cameras()   # WORKER_CAMERAS: scan only this worker's camera folders (two workers split by camera)
    for cam_dir in sorted(p for p in root.iterdir() if p.is_dir()):
        camera_id = segments.camera_of(cam_dir.name)
        if camera_id is None or (mine is not None and camera_id not in mine):
            continue
        files = []
        for f in cam_dir.iterdir():
            if f.is_file():
                st = f.stat()
                files.append({"name": f.name, "mtime": st.st_mtime, "size": st.st_size})

        last: list[str] = []   # this camera's newest segment, as seen by finished()

        def steady(f: dict, cam: str = cam_dir.name, last: list = last) -> bool:
            last.append(f"{cam}/{f['name']}")
            return _hold.steady(last[-1], f["size"], _clock(), quiet_s)

        done = segments.finished(files, now_epoch, quiet_s, SEGMENT_TZ, steady)
        newest.update(last)
        if last and last[0].split("/", 1)[1] not in {s["name"] for s in done}:
            held += 1
        if not done:
            continue
        known = jobs.known_paths(camera_id)
        fresh = [s for s in done if f"{cam_dir.name}/{s['name']}" not in known]
        if fresh and not jobs.camera_exists(camera_id):
            logger.warning(f"{cam_dir.name}: no cameras row {camera_id}, {len(fresh)} segment(s) left unqueued")
            continue
        for s in fresh:
            date = s["start"].strftime("%Y-%m-%d")
            if date not in day_cache:
                day_cache[date] = jobs.schedules_on(date)
            sid = segments.attribute(s["start"], s["end"], day_cache[date], camera_id)
            new_rows.append({"segment_path": f"{cam_dir.name}/{s['name']}", "camera_id": camera_id,
                             "schedule_id": sid, "start": s["start"], "end": s["end"],
                             "state": "queued" if sid else "skipped"})
    _hold.keep_only(newest)
    _waiting = held
    if held:   # every scan while a camera records: debug only
        logger.debug(f"{held} newest segment(s) held until their size stays put for {quiet_s:.0f} s")
    if new_rows:
        jobs.enqueue(new_rows)
        for r in new_rows:
            logger.info(f"enqueue {r['segment_path']} {r['start']:%H:%M:%S}->{r['end']:%H:%M:%S} "
                        f"schedule={r['schedule_id']} {r['state']}")
    return new_rows


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--root", default=RECORDINGS_DIR)
    ap.add_argument("--interval", type=float, default=15)
    a = ap.parse_args()
    while True:
        rows = scan(a.root)
        print(f"scan: {len(rows)} new ({sum(r['state'] == 'queued' for r in rows)} queued, "
              f"{sum(r['state'] == 'skipped' for r in rows)} skipped)", flush=True)
        if a.once:
            break
        time.sleep(a.interval)
