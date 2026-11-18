"""processing_jobs persistence (S3.0b). Every time written here is local wall-clock in APP_TZ (D-2)."""
from __future__ import annotations

import os
import time
from datetime import datetime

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
    """WORKER_CAMERAS="1" / "1,3": this worker handles only these cameras (owner 2026-11-18: two workers, split by camera,
    gk + the SafeWatch server). Unset = every camera (one worker)."""
    v = os.getenv("WORKER_CAMERAS", "").strip()
    return sorted({int(x) for x in v.split(",") if x.strip()}) if v else None


def _cam_filter() -> tuple[str, tuple]:
    cams = my_cameras()
    if not cams:
        return "", ()
    return f" AND camera_id IN ({', '.join(['%s'] * len(cams))})", tuple(cams)


def requeue_stale() -> int:
    """At worker start: a job left 'processing' belongs to a process that died, so queue it again. Its events are
    idempotent (event_key), so the re-run adds nothing already written. With WORKER_CAMERAS only this worker's cameras:
    never the other worker's job in progress."""
    sql, args = _cam_filter()
    return _q("UPDATE processing_jobs SET state = 'queued' WHERE state = 'processing'" + sql, args)


def claim() -> dict | None:
    """NEWEST queued job (then failed ones with attempts left) -> 'processing'. Single worker: no race.
    Owner 2026-11-18: with a backlog, what was just recorded shows up first and the older footage fills in behind
    (store.write_walkby already handles walk-bys written out of time order: the 300 s rule looks both ways).
    JOB_ORDER=oldest restores the old order."""
    order = "segment_start" if os.getenv("JOB_ORDER", "newest").lower() == "oldest" else "segment_start DESC"
    cam_sql, cam_args = _cam_filter()   # two workers split by camera never claim each other's jobs
    rows = _q(
        f"""SELECT * FROM processing_jobs
           WHERE (state = 'queued' OR (state = 'failed' AND attempts < %s)){cam_sql}
           ORDER BY state = 'failed', {order} LIMIT 1""", (MAX_ATTEMPTS, *cam_args), fetch=True)
    if not rows:
        return None
    job = rows[0]
    _q("UPDATE processing_jobs SET state = 'processing', attempts = attempts + 1, started_at = %s, error = NULL WHERE id = %s",
       (now_local(), job["id"]))
    return job


def finish(job_id: int, *, events: int, frames: int, ms: int, rss_mb: int) -> None:
    _q("""UPDATE processing_jobs SET state = 'done', events_written = %s, frames_processed = %s,
          processing_ms = %s, peak_rss_mb = %s, finished_at = %s WHERE id = %s""",
       (events, frames, ms, rss_mb, now_local(), job_id))


def fail(job_id: int, error: str) -> None:
    _q("UPDATE processing_jobs SET state = 'failed', error = %s, finished_at = %s WHERE id = %s",
       (error[:1000], now_local(), job_id))
