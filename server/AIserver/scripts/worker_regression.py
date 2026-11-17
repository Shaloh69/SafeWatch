"""
S3.0c regression (SYNTHETIC, no real people): the offline worker end to end against a dev DB.

  1. make_regression_video.py -> one fmp4 "segment" (2026-10-01 07:10:00, 40 s) + ground truth
  2. fixture rows: student "FX-S30C-A" (embedding = identity_vector('fx-walker-A')), class
     "[FX] S3.0c regression" 07:30-09:00 on that camera (window 07:00 with the 30 min lead, R-10)
  3. `python -m app.worker --drain --fixture-truth` (the real entry point: scan -> job -> events)
  4. checks: 5 events (A1, B, A2, D, E) with the expected identity kind + PPE (D-16, D-7), 1 attendance row
     (A2 within 300 s links the A1 row), 2 Unknowns with the class id (D-21) and event time, clips are
     H.264 with moov before mdat (faststart), box JSON v1 with the subject's boxes
  5. the job is queued again and the worker re-run: NO new rows (idempotent event_key)
  6. cleanup (unless --keep)
Refuses any DB_NAME other than safewatch_dev. Env: DB_* (tunnel), from tests/e2e/.env.server.

Usage: python scripts/worker_regression.py --work <empty scratch dir> [--camera 2] [--keep]
"""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import db  # noqa: E402
from app.worker.engines import identity_vector  # noqa: E402

DAY, START = "2026-10-01", "07:10:00"  # in the PAST: a segment dated in the future never goes quiet
CLASS = "[FX] S3.0c regression"
STUDENT_NO = "FX-S30C-A"
EXPECTED = [  # (offset s, kind, ppe, violations)
    (5.0, "known", "COMPLIANT", []),
    (13.0, "unknown", "NON_COMPLIANT", ["eyeshield_improper"]),
    (21.0, "known", "COMPLIANT", []),
    (21.0, "unknown", "NON_COMPLIANT", ["steel_toe_improper"]),
    # walker E at 30.0 s gives no usable face: NOT recorded (owner ruling 2026-11-17, was a faceless event under D-7)
]
fails = []


def q(sql, args=(), fetch=True):
    conn = db.get_pool().get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(sql, args)
        rows = cur.fetchall() if fetch else cur.rowcount
        conn.commit()
        return rows
    finally:
        conn.close()


def check(ok, what):
    print(("  PASS " if ok else "  FAIL ") + what)
    if not ok:
        fails.append(what)


def cleanup(camera):
    sched = [r["id"] for r in q("SELECT id FROM schedules WHERE class_name = %s", (CLASS,))]
    for sid in sched:
        q("DELETE FROM events WHERE schedule_id = %s", (sid,), fetch=False)
        q("DELETE FROM attendance_logs WHERE schedule_id = %s", (sid,), fetch=False)
        q("DELETE FROM unknown_detections WHERE schedule_id = %s", (sid,), fetch=False)
        q("DELETE FROM processing_jobs WHERE schedule_id = %s", (sid,), fetch=False)
        q("DELETE FROM schedules WHERE id = %s", (sid,), fetch=False)
    q("DELETE FROM processing_jobs WHERE segment_path LIKE %s", (f"camera_{camera}/{DAY}_%",), fetch=False)
    q("DELETE FROM students WHERE student_number = %s", (STUDENT_NO,), fetch=False)


def faststart_h264(path: Path, ffmpeg: str) -> tuple[bool, str]:
    data = path.read_bytes()
    i, order = 0, []
    while i + 8 <= len(data):
        size = int.from_bytes(data[i:i + 4], "big")
        order.append(data[i + 4:i + 8].decode("latin1"))
        if size < 8:
            break
        i += size
    info = subprocess.run([ffmpeg, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    codec = re.search(r"Video: (\w+)", info)
    ok = "moov" in order and "mdat" in order and order.index("moov") < order.index("mdat") and codec and codec.group(1) == "h264"
    return bool(ok), f"atoms {order}, codec {codec.group(1) if codec else None}"


def run_worker(env, truth) -> str:
    # UTF-8 both ways: the worker logs its host name (worker_status), which need not be ASCII
    r = subprocess.run([sys.executable, "-m", "app.worker", "--drain", "--fixture-truth", str(truth)],
                       cwd=ROOT, env={**env, "PYTHONIOENCODING": "utf-8"}, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    out = r.stdout + r.stderr
    if r.returncode != 0:
        print(out)
        raise SystemExit(f"worker exited {r.returncode}")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--camera", type=int, default=2)
    ap.add_argument("--keep", action="store_true")
    a = ap.parse_args()
    if os.environ.get("DB_NAME") != "safewatch_dev":
        raise SystemExit("refusing: DB_NAME must be safewatch_dev")
    rec, clips = a.work / "rec", a.work / "clips"
    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()

    cleanup(a.camera)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "make_regression_video.py"), "--out", str(rec),
                    "--camera", str(a.camera), "--start", f"{DAY} {START}"], check=True)
    teacher = q("SELECT id FROM teachers WHERE email LIKE '%%@fixture.safewatch.local' ORDER BY id LIMIT 1")[0]["id"]
    q("INSERT INTO students (name, student_number, is_enrolled) VALUES ('Fixture Walker A', %s, 1)", (STUDENT_NO,), fetch=False)
    sid_student = q("SELECT id FROM students WHERE student_number = %s", (STUDENT_NO,))[0]["id"]
    q("INSERT INTO face_embeddings (student_id, embedding, angle) VALUES (%s, %s, 'front')",
      (sid_student, json.dumps(identity_vector("fx-walker-A"))), fetch=False)
    q("""INSERT INTO schedules (teacher_id, class_name, session_date, start_time, end_time, camera_ids)
         VALUES (%s, %s, %s, '07:30:00', '09:00:00', %s)""", (teacher, CLASS, DAY, json.dumps([a.camera])), fetch=False)
    sched = q("SELECT id FROM schedules WHERE class_name = %s", (CLASS,))[0]["id"]
    print(f"fixtures: student {sid_student}, class {sched} ({DAY} 07:30-09:00, camera {a.camera})")

    env = {**os.environ, "RECORDINGS_DIR": str(rec), "CLIPS_DIR": str(clips), "APP_TZ": "Asia/Manila",
           "DETECTION_LEAD_MINUTES": "30", "PYTHONIOENCODING": "utf-8"}
    out1 = run_worker(env, rec / "truth.json")
    print("\n".join(l for l in out1.splitlines() if "walk-by" in l or "done:" in l or "motion stretch" in l))

    print("run 1:")
    job = q("SELECT * FROM processing_jobs WHERE segment_path LIKE %s", (f"camera_{a.camera}/{DAY}_%",))
    check(len(job) == 1 and job[0]["state"] == "done" and job[0]["schedule_id"] == sched,
          f"1 job, done, filed under class {sched} (R-10 lead window): {[(j['state'], j['schedule_id']) for j in job]}")
    ev = q("SELECT * FROM events WHERE schedule_id = %s ORDER BY started_at, id", (sched,))
    seg0 = datetime.fromisoformat(f"{DAY} {START}")
    got = []
    for e in ev:
        kind = "known" if e["student_id"] else "unknown" if e["unknown_detection_id"] else "faceless"
        got.append((round((e["started_at"] - seg0).total_seconds()), kind, e["ppe_status"], json.loads(e["violations"] or "[]")))
    exp = [(round(o), k, p, v) for o, k, p, v in EXPECTED]
    check(sorted(map(str, got)) == sorted(map(str, exp)), f"events = expected walk-bys\n      got {got}\n      exp {exp}")
    check(all(e["student_id"] in (None, sid_student) for e in ev), "known walk-bys are the fixture student")
    att = q("SELECT * FROM attendance_logs WHERE schedule_id = %s", (sched,))
    check(len(att) == 1 and att[0]["student_id"] == sid_student and att[0]["entry_type"] == "entry",
          f"1 attendance row for the student (A2 within 300 s is the same sighting): {len(att)}")
    known_ev = [e for e in ev if e["student_id"]]
    check(len(known_ev) == 2 and all(e["attendance_log_id"] == (att[0]["id"] if att else -1) for e in known_ev),
          "both A walk-bys link that attendance row")
    if att:
        check(att[0]["detected_at"] == min(e["started_at"] for e in known_ev).replace(microsecond=0) or
              abs((att[0]["detected_at"] - min(e["started_at"] for e in known_ev)).total_seconds()) < 1,
              f"attendance detected_at = walk-by time, not NOW(): {att[0]['detected_at']}")
    unk = q("SELECT * FROM unknown_detections WHERE schedule_id = %s", (sched,))
    check(len(unk) == 2, f"2 Unknowns (B, D), each linked to the class (D-21): {len(unk)}")
    check(all(u["status"] == "pending" and u["detected_at"].date().isoformat() == DAY for u in unk),
          "Unknowns pending, detected_at = walk-by day (offline time)")
    check(all(e["face_crop_url"] for e in ev if e["student_id"] or e["unknown_detection_id"]) and
          not any(e["face_crop_url"] for e in ev if not (e["student_id"] or e["unknown_detection_id"])),
          "face crops for identified walk-bys only")
    for e in ev:
        clip = clips / e["clip_path"]
        ok, why = faststart_h264(clip, ffmpeg) if clip.exists() else (False, "missing")
        check(ok, f"clip {e['clip_path']}: {why}")
        doc = json.loads((clips / e["boxes_path"]).read_text())
        subj = [b for f in doc["frames"] for b in f["boxes"] if b.get("subject")]
        check(doc["version"] == 1 and doc["width"] == 1280 and len(subj) >= 3 and 1500 <= e["clip_offset_ms"] <= 2100,
              f"box JSON v1: {len(doc['frames'])} frames, {len(subj)} subject boxes, offset {e['clip_offset_ms']} ms")
    counts = (len(ev), len(att), len(unk))

    print("run 2 (same segment queued again):")
    q("UPDATE processing_jobs SET state = 'queued' WHERE id = %s", (job[0]["id"],), fetch=False)
    out2 = run_worker(env, rec / "truth.json")
    m = re.search(r"'skipped_existing': (\d+)", out2)
    check(m and int(m.group(1)) == 5, f"worker skipped the 5 existing walk-bys: {m.group(0) if m else out2[-400:]}")
    after = (len(q("SELECT id FROM events WHERE schedule_id = %s", (sched,))),
             len(q("SELECT id FROM attendance_logs WHERE schedule_id = %s", (sched,))),
             len(q("SELECT id FROM unknown_detections WHERE schedule_id = %s", (sched,))))
    check(after == counts, f"no duplicates after the re-run: events/attendance/unknowns {counts} -> {after}")

    if not a.keep:
        cleanup(a.camera)
        print("cleaned up fixture rows")
    print(f"\n{'ALL PASS' if not fails else f'{len(fails)} FAIL'}")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
