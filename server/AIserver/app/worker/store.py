"""Walk-by -> DB rows, ONE transaction per walk-by (S3.0c). Idempotent on events.event_key: a walk-by whose
key exists is skipped entirely, so re-running a segment (crash, retry, manual requeue) adds nothing.

Rules (§4b, unchanged): nobody is auto-named; a known face (cosine distance <= SIMILARITY_THRESHOLD)
writes attendance for the class window the walk-by falls in; a walk-by within RE_ENTRY_GAP_SECONDS of one of that
student's rows in the same class, BEFORE or AFTER it, is the same sighting (no new row, the event links the existing
one; two cameras are separate jobs written in any order, so the row keeps the earliest time); anything else is an Unknown (matched to a pending one first) with its PPE on the event (D-7). D-23: a pending
Unknown keeps its best UNKNOWN_TOP_K sightings in `samples` (by face quality) and a better sighting replaces its preview;
naming enrolls every sample (APIserver unknowns enroll);
a walk-by with no usable face still gets an event with its PPE (faceless, D-7).
Offline = event time, never NOW(): detected_at and the 300 s gap are computed from the walk-by's own time.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from app import db
from app.models.face_recognizer import FaceRecognizer

RE_ENTRY_GAP_SECONDS = 300   # same value as app/main.py (TRACK-RULES §1: ruled, not a calibration knob)
UNKNOWN_TOP_K = 3            # D-23: sightings kept per pending Unknown (= IDENTITY_TOP_K default; not a threshold)


def event_exists(key: str) -> bool:
    conn = db.get_pool().get_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM events WHERE event_key = %s", (key,))
        return cur.fetchone() is not None
    finally:
        conn.close()


def write_walkby(ev: dict, identity: dict, pending: list[dict]) -> dict:
    """ev: event columns (event_key, camera_id, schedule_id, ppe_status, violations, started_at, ended_at,
    clip_path, clip_offset_ms, boxes_path, face_crop_url, person_crop_url).
    identity: {kind: known|unknown|faceless, student_id?, embedding?, possible?}.
    pending: in-memory pending-Unknown list [{id, embedding}], appended to when a new Unknown is created.
    Returns {event_id, attendance_log_id, unknown_detection_id, created_attendance, created_unknown}."""
    conn = db.get_pool().get_connection()
    out = {"attendance_log_id": None, "unknown_detection_id": None, "created_attendance": False, "created_unknown": False}
    try:
        conn.start_transaction()
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT id FROM events WHERE event_key = %s FOR UPDATE", (ev["event_key"],))
        row = cur.fetchone()
        if row:
            conn.rollback()
            return {**out, "event_id": row["id"], "skipped": True}
        started: datetime = ev["started_at"]
        student_id = None
        if identity["kind"] == "known":
            student_id = identity["student_id"]
            # Two cameras = two jobs written in any order (2026-11-17), so the same-sighting rule looks both ways.
            # FOR UPDATE (2026-11-18, two workers split by camera): locks this student's rows/gap in this class on
            # idx_student_schedule, so two workers seeing one person at the same moment write ONE row, in turn.
            cur.execute(
                """SELECT id, detected_at FROM attendance_logs WHERE student_id = %s AND schedule_id = %s
                   AND detected_at <= %s ORDER BY detected_at DESC LIMIT 1 FOR UPDATE""",
                (student_id, ev["schedule_id"], started))
            last = cur.fetchone()
            cur.execute(
                """SELECT id, detected_at, entry_type FROM attendance_logs WHERE student_id = %s AND schedule_id = %s
                   AND detected_at > %s ORDER BY detected_at ASC LIMIT 1 FOR UPDATE""",
                (student_id, ev["schedule_id"], started))
            nxt = cur.fetchone()
            gap = timedelta(seconds=RE_ENTRY_GAP_SECONDS)
            if last and started - last["detected_at"] < gap:
                out["attendance_log_id"] = last["id"]          # same sighting: link, don't log again
            elif nxt and nxt["detected_at"] - started < gap:
                # same sighting, seen earlier by this camera: the row keeps the EARLIEST time (and that camera)
                cur.execute("UPDATE attendance_logs SET detected_at = %s, camera_id = %s WHERE id = %s",
                            (started, ev["camera_id"], nxt["id"]))
                out["attendance_log_id"] = nxt["id"]
            else:
                if nxt and not last and nxt["entry_type"] == "entry":
                    # this walk-by is now the first of the class: the later row becomes the re-entry
                    cur.execute("UPDATE attendance_logs SET entry_type = %s WHERE id = %s", ("re-entry", nxt["id"]))
                cur.execute(
                    """INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, entry_type, ppe_status,
                       violations, thumbnail_url, face_crop_url, person_crop_url, detected_at)
                       VALUES (%s, %s, %s, 'camera', %s, %s, %s, %s, %s, %s, %s)""",
                    (student_id, ev["schedule_id"], ev["camera_id"], "re-entry" if last else "entry", ev["ppe_status"],
                     json.dumps(ev["violations"]), ev["face_crop_url"], ev["face_crop_url"], ev["person_crop_url"], started))
                out["attendance_log_id"] = cur.lastrowid
                out["created_attendance"] = True
        elif identity["kind"] == "unknown":
            emb = identity["embedding"]
            match = _match_pending(emb, pending)
            sighting = {"score": ev.get("face_score"), "embedding": emb,
                        "face_crop_url": ev["face_crop_url"], "person_crop_url": ev["person_crop_url"]}
            if match is not None:
                out["unknown_detection_id"] = match
                # D-23: keep the best K sightings; a better face replaces the preview the teacher names from
                cur.execute("SELECT samples FROM unknown_detections WHERE id = %s AND status = 'pending' FOR UPDATE", (match,))
                urow = cur.fetchone()
                if urow is not None:
                    samples = json.loads(urow["samples"]) if urow["samples"] else []
                    if better_preview(samples, sighting) and sighting["face_crop_url"]:
                        cur.execute("UPDATE unknown_detections SET face_crop_url = %s, person_crop_url = %s, clip_url = %s WHERE id = %s",
                                    (sighting["face_crop_url"], sighting["person_crop_url"], sighting["face_crop_url"], match))
                        out["preview_upgraded"] = True
                    cur.execute("UPDATE unknown_detections SET samples = %s WHERE id = %s",
                                (json.dumps(merge_samples(samples, sighting)), match))
            else:
                possible = identity.get("possible")
                cur.execute(
                    """INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding,
                       possible_match_student_id, possible_match_distance, face_crop_url, person_crop_url, detected_at, samples)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                    (ev["camera_id"], ev["schedule_id"], ev["face_crop_url"], json.dumps(emb),
                     possible["student_id"] if possible else None, possible["distance"] if possible else None,
                     ev["face_crop_url"], ev["person_crop_url"], started, json.dumps(merge_samples([], sighting))))
                out["unknown_detection_id"] = cur.lastrowid
                out["created_unknown"] = True
        cur.execute(
            """INSERT INTO events (event_key, camera_id, schedule_id, student_id, unknown_detection_id, attendance_log_id,
               ppe_status, violations, started_at, ended_at, clip_path, clip_offset_ms, boxes_path, face_crop_url, person_crop_url)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (ev["event_key"], ev["camera_id"], ev["schedule_id"], student_id, out["unknown_detection_id"],
             out["attendance_log_id"], ev["ppe_status"], json.dumps(ev["violations"]), started, ev["ended_at"],
             ev["clip_path"], ev["clip_offset_ms"], ev["boxes_path"], ev["face_crop_url"], ev["person_crop_url"]))
        out["event_id"] = cur.lastrowid
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
    if out["created_unknown"]:
        pending.append({"id": out["unknown_detection_id"], "embedding": identity["embedding"]})
    return {**out, "skipped": False}


def _match_pending(embedding: list[float], pending: list[dict]) -> int | None:
    """Same comparison as main.find_matching_pending_unknown: the closest pending Unknown within
    SIMILARITY_THRESHOLD is the same not-yet-named face (no second row)."""
    from app.models.face_recognizer import SIMILARITY_THRESHOLD
    best, best_d = None, float("inf")
    for p in pending:
        d = FaceRecognizer.cosine_distance(embedding, p["embedding"])
        if d < best_d:
            best, best_d = p["id"], d
    return best if best_d <= SIMILARITY_THRESHOLD else None


def merge_samples(samples: list[dict], new: dict, k: int = UNKNOWN_TOP_K) -> list[dict]:
    """D-23: the pending Unknown's best K sightings by face quality score, best first. A sighting with no gated face
    (no score / embedding) never enters."""
    if new.get("score") is None or new.get("embedding") is None:
        return list(samples)
    return sorted([*samples, new], key=lambda x: -x["score"])[:k]


def better_preview(samples: list[dict], new: dict) -> bool:
    """D-23: replace the preview crop the teacher names from only when this sighting's face scores higher."""
    if new.get("score") is None:
        return False
    return not samples or new["score"] > max(x["score"] for x in samples)
