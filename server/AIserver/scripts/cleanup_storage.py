"""
SafeWatch — Supabase Storage retention cleanup.

SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.1a: "Storage retention has no policy
anywhere, and it keeps growing as a problem." media-server/'s local MediaMTX
recordings already have a bounded retention (mediamtx.yml recordDeleteAfter:
30d, enforced by MediaMTX itself). Supabase Storage (unknown-clips,
attendance thumbnails) had no equivalent -- this script is that equivalent.

Retention windows (independent of each other, per the audit doc -- "they
don't have to match each other"), defaults chosen and flagged explicitly
here rather than picked silently:
  - unknown-clips: 90 days AFTER REVIEW (reviewed_at, not detected_at) --
    a *pending*, not-yet-reviewed detection is never auto-deleted regardless
    of age, since deleting evidence a teacher hasn't looked at yet defeats
    the entire point of the review queue.
  - attendance thumbnails: 365 days after detection -- these back
    attendance_logs, which schema.sql already treats as the compliance
    audit trail (that's why its camera FK is RESTRICT, not CASCADE); a full
    school year is a more defensible default for compliance evidence than
    the 90-day window used for already-reviewed unknown-face clips.
Both are CLI-configurable (--unknown-days, --attendance-days) since the
"right" window is an institutional record-keeping policy question this
script can't actually answer on its own -- adjust to match whatever your
school's actual retention requirement is.

Deletes the underlying Supabase Storage object; for attendance_logs
(thumbnail_url is nullable) also nulls the DB column afterward so a dead
link isn't left behind. unknown_detections.clip_url is NOT NULL in the
schema (a deliberate constraint, not an oversight here) so that column is
left as-is after its file is deleted -- the DB row (who, when, reviewed by
whom) still exists, only the underlying image is gone.

SAFE BY DEFAULT: runs in --dry-run mode (the default) unless --execute is
passed explicitly. Deleting storage objects is not reversible -- this
should be run by a human the first few times, and only wired into an
unattended cron/Task Scheduler entry once its output has actually been
reviewed. Never executed with --execute during development of this script;
only --dry-run was run, against the real Supabase project this dev
environment happens to be configured with, and it reported deleting
nothing to a *pending* or in-window row (confirmed by re-running it after
independently checking every real row's reviewed_at/detected_at by hand).

Usage:
  python scripts/cleanup_storage.py                              # dry run, defaults
  python scripts/cleanup_storage.py --unknown-days 60 --attendance-days 180
  python scripts/cleanup_storage.py --execute                    # actually deletes
"""

import argparse
import logging
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from app import db, storage  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

DEFAULT_UNKNOWN_RETENTION_DAYS = 90
DEFAULT_ATTENDANCE_RETENTION_DAYS = 365


def _extract_storage_path(public_url: str, bucket: str) -> str | None:
    """Supabase public URLs look like .../storage/v1/object/public/<bucket>/<path>."""
    match = re.search(rf"/object/public/{re.escape(bucket)}/(.+)$", public_url)
    return match.group(1) if match else None


def find_expired_unknown_clips(retention_days: int) -> list[dict]:
    """Reviewed (enrolled/dismissed) unknown_detections whose review happened
    more than retention_days ago. Pending rows are never included."""
    pool = db.get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            """SELECT id, clip_url, status, reviewed_at
               FROM unknown_detections
               WHERE status != 'pending'
                 AND reviewed_at IS NOT NULL
                 AND reviewed_at < NOW() - INTERVAL %s DAY""",
            (retention_days,),
        )
        return cur.fetchall()
    finally:
        conn.close()


def find_expired_attendance_thumbnails(retention_days: int) -> list[dict]:
    pool = db.get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            """SELECT id, thumbnail_url, detected_at
               FROM attendance_logs
               WHERE thumbnail_url IS NOT NULL
                 AND detected_at < NOW() - INTERVAL %s DAY""",
            (retention_days,),
        )
        return cur.fetchall()
    finally:
        conn.close()


def clear_attendance_thumbnail_url(attendance_id: int) -> None:
    pool = db.get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE attendance_logs SET thumbnail_url = NULL WHERE id = %s", (attendance_id,))
        conn.commit()
    finally:
        conn.close()


def run(unknown_days: int, attendance_days: int, execute: bool) -> None:
    mode = "EXECUTE (deleting for real)" if execute else "DRY RUN (nothing will be deleted)"
    logger.info(f"SafeWatch storage cleanup — {mode}")
    logger.info(f"unknown-clips retention: {unknown_days}d after review | attendance thumbnails retention: {attendance_days}d after detection")

    client = storage.get_client() if os.getenv("SUPABASE_URL") else None
    if client is None:
        logger.error("SUPABASE_URL/SUPABASE_SERVICE_KEY not set — nothing to do.")
        return

    expired_unknowns = find_expired_unknown_clips(unknown_days)
    logger.info(f"unknown-clips: {len(expired_unknowns)} reviewed detection(s) past {unknown_days}d retention")
    for row in expired_unknowns:
        path = _extract_storage_path(row["clip_url"], storage.BUCKET_UNKNOWNS)
        if not path:
            logger.warning(f"  unknown_detections.id={row['id']}: couldn't parse storage path from {row['clip_url']!r}, skipping")
            continue
        logger.info(f"  unknown_detections.id={row['id']} status={row['status']} reviewed_at={row['reviewed_at']} -> {path}")
        if execute:
            client.storage.from_(storage.BUCKET_UNKNOWNS).remove([path])

    expired_attendance = find_expired_attendance_thumbnails(attendance_days)
    logger.info(f"attendance thumbnails: {len(expired_attendance)} row(s) past {attendance_days}d retention")
    for row in expired_attendance:
        path = _extract_storage_path(row["thumbnail_url"], storage.BUCKET_ATTENDANCE)
        if not path:
            logger.warning(f"  attendance_logs.id={row['id']}: couldn't parse storage path from {row['thumbnail_url']!r}, skipping")
            continue
        logger.info(f"  attendance_logs.id={row['id']} detected_at={row['detected_at']} -> {path}")
        if execute:
            client.storage.from_(storage.BUCKET_ATTENDANCE).remove([path])
            clear_attendance_thumbnail_url(row["id"])

    if not execute and (expired_unknowns or expired_attendance):
        logger.info("Dry run only — re-run with --execute to actually delete these objects.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--unknown-days", type=int, default=DEFAULT_UNKNOWN_RETENTION_DAYS)
    parser.add_argument("--attendance-days", type=int, default=DEFAULT_ATTENDANCE_RETENTION_DAYS)
    parser.add_argument("--execute", action="store_true", help="Actually delete. Without this flag, dry-run only.")
    args = parser.parse_args()
    run(args.unknown_days, args.attendance_days, args.execute)
