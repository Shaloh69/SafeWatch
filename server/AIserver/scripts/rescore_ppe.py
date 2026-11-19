"""Re-score past walk-bys' PPE verdicts from their saved box JSON (owner 2026-11-19, AskUserQuestion: "Majority wins"
+ "Re-score from saved boxes"). No video is re-processed: each event's box JSON holds, per frame, the subject's
person box and the PPE item boxes the worker attributed to that person (same track id).

  python scripts/rescore_ppe.py            DRY RUN (default): prints counts only, writes nothing
  python scripts/rescore_ppe.py --apply    writes events.ppe_status/violations (+ the attendance row the event wrote),
                                           after saving every changed row's old values to --backup (JSON, undo)
  python scripts/rescore_ppe.py --undo F   puts the old values from backup F back

Faithfulness check (dry run): the OLD rule replayed from the same box JSON must reproduce the stored verdicts; a
mismatch means the clip's box JSON does not hold all of the walker's frames, and that event is left alone.
Prints ids and counts only, never names (P1). Run from server/AIserver with the production .env loaded.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

load_dotenv()
from app import db  # noqa: E402
from app.models.ppe_classes import REQUIRED_CATEGORIES  # noqa: E402
from app.reliability import PPE_VIOLATION_MIN_FRAMES  # noqa: E402
from app.worker import persons  # noqa: E402


def old_rule(frames, k=PPE_VIOLATION_MIN_FRAMES):
    """The rule before 2026-11-19 (improper on >= k frames wins), kept here only for the faithfulness check."""
    verdict = {}
    for cat in REQUIRED_CATEGORIES:
        improper = sum(1 for f in frames if f.get(cat) == "improper")
        proper = sum(1 for f in frames if f.get(cat) == "proper")
        if improper >= k:
            verdict[cat] = "improper"
        elif proper:
            verdict[cat] = "proper"
    return persons.status_of(verdict)


def subject_frames(box_json: dict) -> list[dict]:
    """Per frame where the subject is visible: {category: proper|improper} from the items on the subject's track
    (within a frame improper wins, exactly as persons.frame_items_by_person)."""
    out = []
    for fr in box_json.get("frames", []):
        boxes = fr.get("boxes", [])
        subj = [b["track"] for b in boxes if b.get("cls") == "person" and b.get("subject")]
        if not subj:
            continue
        cats: dict[str, str] = {}
        for b in boxes:
            if b.get("cls") in persons.CATEGORY_OF and b.get("track") in subj:
                cat, state = persons.CATEGORY_OF[b["cls"]]
                if cats.get(cat) != "improper":
                    cats[cat] = state
        out.append(cats)
    return out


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


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--undo")
    ap.add_argument("--backup", default=f"rescore-ppe-backup-{datetime.now():%Y%m%d-%H%M%S}.json")
    a = ap.parse_args()
    if os.getenv("DB_NAME") not in ("safewatch", "safewatch_dev"):
        print(f"refused: DB_NAME={os.getenv('DB_NAME')!r}")
        return 9

    if a.undo:
        rows = json.load(open(a.undo, encoding="utf-8"))
        for r in rows:
            q("UPDATE events SET ppe_status = %s, violations = %s WHERE id = %s", (r["ppe_status"], r["violations"], r["id"]), fetch=False)
            if r.get("attendance_log_id") and r.get("att_ppe_status") is not None:
                q("UPDATE attendance_logs SET ppe_status = %s, violations = %s WHERE id = %s",
                  (r["att_ppe_status"], r["att_violations"], r["attendance_log_id"]), fetch=False)
        print(f"undone: {len(rows)} event(s) back to their old verdicts")
        return 0

    clips = os.getenv("CLIPS_DIR", "")
    events = q("""SELECT e.id, e.ppe_status, e.violations, e.boxes_path, e.started_at, e.attendance_log_id,
                         a.detected_at AS att_at, a.ppe_status AS att_ppe_status, a.violations AS att_violations
                  FROM events e LEFT JOIN attendance_logs a ON a.id = e.attendance_log_id ORDER BY e.id""")
    stats = {"events": len(events), "no_box_json": 0, "unfaithful": 0, "same": 0, "changed": 0}
    transitions: dict[str, int] = {}
    changes = []
    for e in events:
        path = os.path.join(clips, e["boxes_path"]) if e["boxes_path"] else ""
        if not path or not os.path.exists(path):
            stats["no_box_json"] += 1
            continue
        frames = subject_frames(json.load(open(path, encoding="utf-8")))
        stored_v = e["violations"] if isinstance(e["violations"], list) else json.loads(e["violations"] or "[]")
        if old_rule(frames) != (e["ppe_status"], sorted(stored_v)):
            stats["unfaithful"] += 1         # the box JSON does not reproduce what the worker decided: leave it
            continue
        new = persons.aggregate_track(frames)
        if new == (e["ppe_status"], sorted(stored_v)):
            stats["same"] += 1
            continue
        stats["changed"] += 1
        key = f"{e['ppe_status']} {sorted(stored_v)} -> {new[0]} {new[1]}"
        transitions[key] = transitions.get(key, 0) + 1
        # the attendance row follows the event only if this event wrote it (same second, the row's own walk-by)
        owns_att = bool(e["attendance_log_id"] and e["att_at"] and abs((e["att_at"] - e["started_at"].replace(microsecond=0)).total_seconds()) < 1)
        changes.append({"id": e["id"], "ppe_status": e["ppe_status"], "violations": json.dumps(stored_v),
                        "new": new, "attendance_log_id": e["attendance_log_id"] if owns_att else None,
                        "att_ppe_status": e["att_ppe_status"] if owns_att else None,
                        "att_violations": (e["att_violations"] if isinstance(e["att_violations"], str) else json.dumps(e["att_violations"])) if owns_att else None})
    print(json.dumps(stats))
    for k, n in sorted(transitions.items(), key=lambda x: -x[1]):
        print(f"  {n:4d}  {k}")
    print(f"  attendance rows that follow: {sum(1 for c in changes if c['attendance_log_id'])}")
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return 0
    with open(a.backup, "w", encoding="utf-8") as f:
        json.dump([{k: v for k, v in c.items() if k != "new"} for c in changes], f, default=str)
    for c in changes:
        st, vi = c["new"]
        q("UPDATE events SET ppe_status = %s, violations = %s WHERE id = %s", (st, json.dumps(vi), c["id"]), fetch=False)
        if c["attendance_log_id"]:
            q("UPDATE attendance_logs SET ppe_status = %s, violations = %s WHERE id = %s", (st, json.dumps(vi), c["attendance_log_id"]), fetch=False)
    print(f"applied: {len(changes)} event(s); backup {os.path.abspath(a.backup)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
