"""
D-23 (S3.8) live regression: a pending Unknown keeps its best sightings; naming enrolls them all; the student is then
recognised from an angle only the 2nd sighting covered. Real store.write_walkby + the real APIserver enroll route +
the dev DB. Synthetic 512-d identities only (P1). Refuses any DB but safewatch_dev; removes every row it made.

    python scripts/d23_regression.py --api http://localhost:3011     (DB_* env = the dev DB, as worker_regression)
Geometry: v1 = b; v2 = 0.62 b + 0.785 u (cos-distance 0.38 to v1: within SIMILARITY_THRESHOLD 0.40 -> same pending
Unknown); v3 = 0.95 v2 + 0.312 w (0.05 to v2, 0.411 to v1). So v3 matches only if v2 was enrolled too.
"""
import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import db  # noqa: E402
from app.models.face_recognizer import SIMILARITY_THRESHOLD, FaceRecognizer  # noqa: E402
from app.worker import store  # noqa: E402
from app.worker.process import decide_identity  # noqa: E402

ok_all = True


def check(name, ok, info=""):
    global ok_all
    ok_all &= bool(ok)
    print(f"  {'PASS' if ok else 'FAIL'} {name}{'  ' + str(info) if info else ''}")


def api(base, path, token=None, body=None):
    req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None, method="POST" if body is not None else "GET",
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:3011")
    a = ap.parse_args()
    if os.getenv("DB_NAME") != "safewatch_dev":
        sys.exit("refusing: DB_NAME is not safewatch_dev")
    rng = np.random.default_rng(23)
    q, _ = np.linalg.qr(rng.standard_normal((512, 4)))
    b, u, w = q[:, 0], q[:, 1], q[:, 2]
    v1 = b
    v2 = 0.62 * b + np.sqrt(1 - 0.62 ** 2) * u
    v3 = 0.95 * v2 + np.sqrt(1 - 0.95 ** 2) * w
    d = FaceRecognizer.cosine_distance
    print(f"distances: v1-v2 {d(v1.tolist(), v2.tolist()):.3f}, v3-v2 {d(v3.tolist(), v2.tolist()):.3f}, v3-v1 {d(v3.tolist(), v1.tolist()):.3f} (threshold {SIMILARITY_THRESHOLD})")

    conn = db.get_pool().get_connection()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT id FROM cameras ORDER BY id LIMIT 1")
    cam = cur.fetchone()["id"]
    cur.execute("SELECT id, session_date, start_time FROM schedules WHERE session_date <= CURDATE() ORDER BY session_date DESC, start_time DESC LIMIT 1")
    sc = cur.fetchone()
    conn.close()
    t0 = datetime.combine(sc["session_date"], datetime.min.time()) + sc["start_time"] + timedelta(minutes=5)
    keys, unknown_id, student_id = [], None, None

    def walk(i, emb, score):
        key = f"d23-fixture:{cam}:{t0:%Y%m%d%H%M%S}:{i}"
        keys.append(key)
        ev = {"event_key": key, "camera_id": cam, "schedule_id": sc["id"], "ppe_status": "UNKNOWN", "violations": [],
              "started_at": t0 + timedelta(minutes=i), "ended_at": t0 + timedelta(minutes=i, seconds=3),
              "clip_path": f"events/d23/{i}.mp4", "clip_offset_ms": 0, "boxes_path": f"events/d23/{i}.json",
              "face_crop_url": f"events/d23/{i}_face.jpg", "person_crop_url": f"events/d23/{i}_person.jpg", "face_score": score}
        return store.write_walkby(ev, {"kind": "unknown", "embedding": emb.tolist(), "possible": None}, pending)

    try:
        pending = []
        r1 = walk(1, v1, 0.30)
        unknown_id = r1["unknown_detection_id"]
        check("sighting 1 creates a pending Unknown", r1["created_unknown"])
        r2 = walk(2, v2, 0.80)
        check("sighting 2 (other angle, same person) joins that Unknown, no second row", not r2["created_unknown"] and r2["unknown_detection_id"] == unknown_id)
        check("better face replaced the preview", r2.get("preview_upgraded") is True)
        conn = db.get_pool().get_connection(); cur = conn.cursor(dictionary=True)
        cur.execute("SELECT face_crop_url, samples FROM unknown_detections WHERE id = %s", (unknown_id,))
        row = cur.fetchone(); conn.close()
        samples = json.loads(row["samples"])
        check("DB preview = sighting 2's crop", row["face_crop_url"] == "events/d23/2_face.jpg", row["face_crop_url"])
        check("DB keeps 2 samples, best first", [s["score"] for s in samples] == [0.8, 0.3], [s["score"] for s in samples])

        tok = api(a.api, "/api/auth/admin/login", body={"email": "admin@safewatch.local", "password": "password123"})["token"]
        res = api(a.api, f"/api/unknowns/{unknown_id}/enroll", tok, {"name": "D23 Fixture Student"})
        student_id = res["student_id"]
        known = db.fetch_all_embeddings()
        mine = [k for k in known if k["student_id"] == student_id]
        check("naming enrolled both sightings (2 face_embeddings rows)", len(mine) == 2, len(mine))
        ident = decide_identity(v3.tolist(), known)
        check("sighting 3 (angle only sighting 2 saw) is recognised as the named student", ident.get("kind") == "known" and ident.get("student_id") == student_id, ident.get("kind"))
        control = decide_identity(v3.tolist(), [{"student_id": student_id, "embedding": v1.tolist()}])
        check("control: with the first sighting only, sighting 3 would be an Unknown (why D-23 matters)", control["kind"] == "unknown")
    finally:
        conn = db.get_pool().get_connection(); cur = conn.cursor()
        for k in keys:
            cur.execute("DELETE FROM events WHERE event_key = %s", (k,))
        if student_id:
            cur.execute("DELETE FROM attendance_logs WHERE student_id = %s", (student_id,))   # R-12 backfill on naming
            cur.execute("DELETE FROM face_embeddings WHERE student_id = %s", (student_id,))
        if unknown_id:
            cur.execute("DELETE FROM unknown_detections WHERE id = %s", (unknown_id,))
        if student_id:
            cur.execute("DELETE FROM students WHERE id = %s", (student_id,))
        conn.commit()
        cur.execute("SELECT COUNT(*) FROM events WHERE event_key LIKE 'd23-fixture:%'")
        print(f"  cleanup: d23 events left {cur.fetchone()[0]}")
        conn.close()
    print("ALL PASS" if ok_all else "FAILED")
    sys.exit(0 if ok_all else 1)


if __name__ == "__main__":
    main()
