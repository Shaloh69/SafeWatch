"""processing_jobs persistence (S3.0b). Every time written here is local wall-clock in APP_TZ (D-2)."""
from __future__ import annotations

import os
import time
from datetime import datetime, timedelta

from app import db
from app.worker import windows as W

MAX_ATTEMPTS = int(os.getenv("WORKER_MAX_ATTEMPTS", "3"))


def now_local() -> datetime:
    return W.wall_clock(time.time())


def _q(sql: str, args: tuple = (), *, fetch: bool = False, many: bool = False):
    conn = db.get_pool().get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        if many:
            cur.executemany(sql, args)
        else:
            cur.execute(sql, args)
        rows = cur.fetchall() if fetch else None
        conn.commit()
        return rows if fetch else cur.rowcount
    finally:
        conn.close()


def schedules_on(date: str) -> list[dict]:
    return _q("SELECT id, camera_ids, start_time, end_time FROM schedules WHERE session_date = %s", (date,), fetch=True)


def known_paths(camera_id: int) -> set[str]:
    return {r["segment_path"] for r in _q(
        "SELECT segment_path FROM processing_jobs WHERE camera_id = %s", (camera_id,), fetch=True)}


def rostered(schedule_ids: list[int], student_id: int) -> set[int]:
    """Of these class sessions, the ones whose roster (schedule_students, R-1) lists the student."""
    if not schedule_ids:
        return set()
    marks = ", ".join(["%s"] * len(schedule_ids))
    return {int(r["schedule_id"]) for r in _q(
        f"SELECT schedule_id FROM schedule_students WHERE student_id = %s AND schedule_id IN ({marks})",
        (student_id, *schedule_ids), fetch=True)}


def camera_exists(camera_id: int) -> bool:
    return bool(_q("SELECT 1 FROM cameras WHERE id = %s", (camera_id,), fetch=True))


def camera_region(camera_id: int):
    """The camera's entrance region (D-18) as a polygon, or None (no region / unreadable: every track counts,
    never silently drop walk-bys because of a bad config; the caller logs it)."""
    from app.worker import region
    rows = _q("SELECT entrance_region FROM cameras WHERE id = %s", (camera_id,), fetch=True)
    return region.parse(rows[0]["entrance_region"]) if rows else None


def enqueue(rows: list[dict]) -> int:
    """rows: {segment_path, camera_id, schedule_id, start, end, state}. INSERT IGNORE on the unique path,
    so two scans (or a scan racing a restart) never queue a segment twice."""
    if not rows:
        return 0
    now = now_local()
    return _q(
        """INSERT IGNORE INTO processing_jobs
           (segment_path, camera_id, schedule_id, segment_start, segment_end, state, enqueued_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s)""",
        [(r["segment_path"], r["camera_id"], r["schedule_id"], r["start"], r["end"], r["state"], now) for r in rows],
        many=True)


def my_cameras() -> list[int] | None:
    """WORKER_CAMERAS="1" / "1,3": the camera folders this worker SCANS (and, with JOB_QUEUE=own, the only cameras it
    claims; owner 2026-11-18: two workers split by camera). Unset = every camera."""
    v = os.getenv("WORKER_CAMERAS", "").strip()
    return sorted({int(x) for x in v.split(",") if x.strip()}) if v else None


def shared_queue() -> bool:
    """JOB_QUEUE=shared (owner 2026-11-19: "make the pc that is slower give more work to the other, dynamic"): every
    worker claims the newest job of ANY camera, so the faster machine ends up doing more. Default 'own' = the camera split."""
    return os.getenv("JOB_QUEUE", "own").strip().lower() == "shared"


def _cam_filter() -> tuple[str, tuple]:
    cams = my_cameras()
    if not cams or shared_queue():
        return "", ()
    return f" AND camera_id IN ({', '.join(['%s'] * len(cams))})", tuple(cams)


LIVE_S = int(os.getenv("WORKER_LIVE_S", "120"))   # a heartbeat / claim younger than this = a worker is on it


def requeue_orphans() -> int:
    """Shared queue: a job 'processing' that NO worker with a fresh heartbeat holds (worker_status.current_job_id;
    this worker's own job is in its own heartbeat) and that was claimed more than LIVE_S ago (its claimer may not have
    written the heartbeat yet) is an orphan of a dead process: queue it again. Run at start AND periodically (seen
    2026-11-19: a worker killed seconds after a claim left job 1844 stuck, because the restart came inside LIVE_S)."""
    recent = now_local() - timedelta(seconds=LIVE_S)
    return _q("""UPDATE processing_jobs SET state = 'queued' WHERE state = 'processing'
                 AND id NOT IN (SELECT current_job_id FROM worker_status
                                WHERE current_job_id IS NOT NULL AND heartbeat_at > NOW() - INTERVAL %s SECOND)
                 AND (started_at IS NULL OR started_at < %s)""", (LIVE_S, recent))


def requeue_stale(me: str = "") -> int:
    """At worker start: a job left 'processing' belongs to a process that died, so queue it again. Its events are
    idempotent (event_key), so the re-run adds nothing already written. Camera split: only this worker's cameras
    (never the other worker's job in progress). Shared queue: requeue_orphans() (any camera, never a live worker's
    job; this worker's own row was reset to no job by Heartbeat.start)."""
    if shared_queue():
        return requeue_orphans()
    sql, args = _cam_filter()
    return _q("UPDATE processing_jobs SET state = 'queued' WHERE state = 'processing'" + sql, args)


CLAIM_TRIES = 5


def claim() -> dict | None:
    """NEWEST queued job (then failed ones with attempts left) -> 'processing'.
    Owner 2026-11-18: with a backlog, what was just recorded shows up first and the older footage fills in behind
    (store.write_walkby already handles walk-bys written out of time order: the 300 s rule looks both ways).
    JOB_ORDER=oldest restores the old order.
    ATOMIC (2026-11-19, two workers on one queue): the UPDATE only wins if the row is still in the state we read; if
    the other worker took it first (0 rows changed), the next candidate is tried."""
    order = "segment_start" if os.getenv("JOB_ORDER", "newest").lower() == "oldest" else "segment_start DESC"
    cam_sql, cam_args = _cam_filter()   # camera split: never each other's jobs; shared queue: any camera
    for _ in range(CLAIM_TRIES):
        rows = _q(
            f"""SELECT * FROM processing_jobs
               WHERE (state = 'queued' OR (state = 'failed' AND attempts < %s)){cam_sql}
               ORDER BY state = 'failed', {order} LIMIT 1""", (MAX_ATTEMPTS, *cam_args), fetch=True)
        if not rows:
            return None
        job = rows[0]
        won = _q("""UPDATE processing_jobs SET state = 'processing', attempts = attempts + 1, started_at = %s, error = NULL
                    WHERE id = %s AND state = %s AND attempts = %s""",
                 (now_local(), job["id"], job["state"], job["attempts"]))
        if won == 1:
            return job
    return None


def finish(job_id: int, *, events: int, frames: int, ms: int, rss_mb: int) -> None:
    _q("""UPDATE processing_jobs SET state = 'done', events_written = %s, frames_processed = %s,
          processing_ms = %s, peak_rss_mb = %s, finished_at = %s WHERE id = %s""",
       (events, frames, ms, rss_mb, now_local(), job_id))


def fail(job_id: int, error: str) -> None:
    _q("UPDATE processing_jobs SET state = 'failed', error = %s, finished_at = %s WHERE id = %s",
       (error[:1000], now_local(), job_id))
