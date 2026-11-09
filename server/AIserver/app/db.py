"""
MySQL connection pool (the server PC's MySQL, R-25; no Aiven).
All face embeddings are loaded from here so recognition is shared across cameras.
TLS only when DB_SSL_CA is set (a remote DB); the server-PC DB is local or reached through an SSH tunnel.
"""

import os
import json
import logging
import mysql.connector
from mysql.connector.pooling import MySQLConnectionPool

logger = logging.getLogger(__name__)

_pool: MySQLConnectionPool | None = None


def get_pool() -> MySQLConnectionPool:
    global _pool
    if _pool is None:
        _pool = MySQLConnectionPool(
            pool_name="safewatch",
            pool_size=5,
            host=os.environ["DB_HOST"],
            port=int(os.environ.get("DB_PORT", 3306)),
            user=os.environ["DB_USER"],
            password=os.environ["DB_PASSWORD"],
            database=os.environ["DB_NAME"],
            **({"ssl_ca": os.environ["DB_SSL_CA"]} if os.environ.get("DB_SSL_CA") else {"ssl_disabled": True}),
        )
        logger.info(f"MySQL pool connected ({os.environ['DB_HOST']}:{os.environ.get('DB_PORT', 3306)}/{os.environ['DB_NAME']})")
    return _pool


def fetch_all_embeddings() -> list[dict]:
    """
    Load every face embedding from the DB.
    Called on startup and after any new enrollment.
    Returns: [{"student_id": int, "embedding": list[float]}, ...]
    """
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT student_id, embedding FROM face_embeddings")
        rows = cur.fetchall()
        return [{"student_id": r["student_id"], "embedding": json.loads(r["embedding"])} for r in rows]
    finally:
        conn.close()


def save_embedding(
    student_id: int,
    embedding: list[float],
    source_url: str | None = None,
    angle: str | None = None,
) -> int:
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO face_embeddings (student_id, embedding, source_url, angle) VALUES (%s, %s, %s, %s)",
            (student_id, json.dumps(embedding), source_url, angle),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def get_enrollment_angles(student_id: int) -> list[str]:
    """Which of the C1a-recommended angles (front/down/left/right/no_glasses)
    this student already has a photo for -- lets the enrollment UI show
    completion progress rather than a bare embedding count."""
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT DISTINCT angle FROM face_embeddings WHERE student_id = %s AND angle IS NOT NULL",
            (student_id,),
        )
        return [row[0] for row in cur.fetchall()]
    finally:
        conn.close()


def get_pending_unknown_embeddings() -> list[dict]:
    """
    Every pending unknown_detections embedding, so a repeatedly-seen
    not-yet-named face can be matched against the existing review queue
    instead of creating a new row (and re-uploading a clip) every time.
    Returns: [{"id": int, "embedding": list[float]}, ...]
    """
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT id, embedding FROM unknown_detections WHERE status = 'pending'")
        rows = cur.fetchall()
        return [{"id": r["id"], "embedding": json.loads(r["embedding"])} for r in rows]
    finally:
        conn.close()


def create_unknown_detection(
    camera_id: int,
    schedule_id: int | None,
    clip_url: str,
    embedding: list[float],
    possible_match_student_id: int | None = None,
    possible_match_distance: float | None = None,
    face_crop_url: str | None = None,
    person_crop_url: str | None = None,
) -> int:
    # SAFEWATCH_MODEL_TRAINING.md C1b: face_crop_url/person_crop_url are the
    # actual identity-focused/full-context crops; clip_url is kept (and set
    # to the same image as face_crop_url by the caller) so existing readers
    # of clip_url keep working unchanged.
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """INSERT INTO unknown_detections
               (camera_id, schedule_id, clip_url, embedding,
                possible_match_student_id, possible_match_distance,
                face_crop_url, person_crop_url)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (camera_id, schedule_id, clip_url, json.dumps(embedding),
             possible_match_student_id, possible_match_distance,
             face_crop_url, person_crop_url),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def log_attendance(
    student_id: int,
    schedule_id: int,
    camera_id: int,
    entry_type: str,
    ppe_status: str,
    violations: list[str],
    thumbnail_url: str | None,
    face_crop_url: str | None = None,
    person_crop_url: str | None = None,
) -> int:
    # Same back-compat note as create_unknown_detection above --
    # thumbnail_url stays populated (as face_crop_url's value) for existing
    # readers; face_crop_url/person_crop_url are the new explicit columns
    # the shared DetectionThumbnail component (C1b) actually reads.
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """INSERT INTO attendance_logs
               (student_id, schedule_id, camera_id, entry_type, ppe_status, violations,
                thumbnail_url, face_crop_url, person_crop_url)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (student_id, schedule_id, camera_id, entry_type, ppe_status,
             json.dumps(violations), thumbnail_url, face_crop_url, person_crop_url),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def get_last_attendance_gap_seconds(student_id: int, schedule_id: int) -> int | None:
    """
    Seconds since this student's most recent attendance_logs row for this
    schedule, or None if they have no row yet this session. Computed by MySQL
    (TIMESTAMPDIFF against NOW()) rather than in Python, so this isn't thrown
    off by any clock skew between the AIserver host and the DB server.
    """
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            """SELECT TIMESTAMPDIFF(SECOND, MAX(detected_at), NOW()) AS gap_seconds
               FROM attendance_logs
               WHERE student_id = %s AND schedule_id = %s""",
            (student_id, schedule_id),
        )
        row = cur.fetchone()
        return row["gap_seconds"] if row and row["gap_seconds"] is not None else None
    finally:
        conn.close()


def get_active_schedule(camera_id: int, schedule_id: int | None = None) -> dict | None:
    """
    Return the currently active schedule for a camera, if any.

    POST /api/schedules now rejects overlapping schedules on a shared camera
    (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.4), so in steady state there should
    only ever be one match here — but this stays defensive on two fronts:
      - If the caller already knows which schedule this frame belongs to
        (schedule_id), honor that one directly rather than re-deriving a
        possibly different match.
      - If falling back to a plain camera+time lookup, resolve ties
        deterministically (most recently started, then highest id) instead
        of relying on MySQL's arbitrary LIMIT 1 order.
    """
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)

        if schedule_id is not None:
            cur.execute(
                """SELECT id, teacher_id, class_name, session_date, start_time, end_time
                   FROM schedules
                   WHERE id = %s
                     AND session_date = CURDATE()
                     AND start_time <= CURTIME()
                     AND end_time   >= CURTIME()
                     AND JSON_CONTAINS(camera_ids, CAST(%s AS JSON))""",
                (schedule_id, camera_id),
            )
            row = cur.fetchone()
            if row:
                return row
            logger.warning(
                f"schedule_id {schedule_id} given for camera {camera_id} but not "
                f"currently active for it — falling back to camera+time lookup"
            )

        cur.execute(
            """SELECT id, teacher_id, class_name, session_date, start_time, end_time
               FROM schedules
               WHERE session_date = CURDATE()
                 AND start_time <= CURTIME()
                 AND end_time   >= CURTIME()
                 AND JSON_CONTAINS(camera_ids, CAST(%s AS JSON))
               ORDER BY start_time DESC, id DESC
               LIMIT 1""",
            (camera_id,),
        )
        return cur.fetchone()
    finally:
        conn.close()


def get_last_unsupervised_alert_gap_seconds(camera_id: int, student_id: int | None) -> int | None:
    """Same idea as get_last_attendance_gap_seconds, scoped to unsupervised_alerts."""
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        if student_id is not None:
            cur.execute(
                """SELECT TIMESTAMPDIFF(SECOND, MAX(detected_at), NOW()) AS gap_seconds
                   FROM unsupervised_alerts
                   WHERE camera_id = %s AND student_id = %s""",
                (camera_id, student_id),
            )
        else:
            cur.execute(
                """SELECT TIMESTAMPDIFF(SECOND, MAX(detected_at), NOW()) AS gap_seconds
                   FROM unsupervised_alerts
                   WHERE camera_id = %s AND student_id IS NULL""",
                (camera_id,),
            )
        row = cur.fetchone()
        return row["gap_seconds"] if row and row["gap_seconds"] is not None else None
    finally:
        conn.close()


def create_unsupervised_alert(
    camera_id: int,
    student_id: int | None,
    ppe_status: str,
    violations: list[str],
    thumbnail_url: str | None,
) -> int:
    pool = get_pool()
    conn = pool.get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """INSERT INTO unsupervised_alerts
               (camera_id, student_id, ppe_status, violations, thumbnail_url)
               VALUES (%s, %s, %s, %s, %s)""",
            (camera_id, student_id, ppe_status, json.dumps(violations), thumbnail_url),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()
