"""Two cameras, one walker (2026-11-17, PC relay with two perspectives).

Each camera's recording is its own processing job, so walk-bys are NOT written in time order: camera 2's sighting at
07:31:05 can be written before camera 1's at 07:31:02. The 300 s same-sighting rule must hold in BOTH directions,
otherwise the earlier sighting logs a second 'entry' row for the same student in the same class.

Runs the real store.write_walkby against a small in-memory stand-in for the two tables it touches (no MySQL)."""
from datetime import datetime, timedelta

from app.worker import store


class FakeDB:
    def __init__(self):
        self.att: list[dict] = []
        self.events: list[dict] = []

    # mysql.connector pool -> connection -> cursor, just what write_walkby uses
    def get_pool(self):
        return self

    def get_connection(self):
        return _Conn(self)


class _Conn:
    def __init__(self, db):
        self.db = db

    def start_transaction(self): pass
    def commit(self): pass
    def rollback(self): pass
    def close(self): pass

    def cursor(self, dictionary=False):
        return _Cur(self.db)


class _Cur:
    def __init__(self, db):
        self.db, self._one, self.lastrowid = db, None, None

    def fetchone(self):
        return self._one

    def execute(self, sql, params=()):
        q = " ".join(sql.split())
        self._one = None
        if q.startswith("SELECT id FROM events WHERE event_key"):
            self._one = next(({"id": e["id"]} for e in self.db.events if e["key"] == params[0]), None)
        elif q.startswith("SELECT") and "FROM attendance_logs" in q:
            sid, sched, t = params[0], params[1], params[2]
            rows = [r for r in self.db.att if r["student_id"] == sid and r["schedule_id"] == sched]
            if "detected_at <= %s" in q:
                rows = sorted((r for r in rows if r["detected_at"] <= t), key=lambda r: r["detected_at"], reverse=True)
            elif "detected_at > %s" in q:
                rows = sorted((r for r in rows if r["detected_at"] > t), key=lambda r: r["detected_at"])
            else:
                raise AssertionError(f"unexpected attendance query: {q}")
            self._one = dict(rows[0]) if rows else None
        elif q.startswith("INSERT INTO attendance_logs"):
            rid = len(self.db.att) + 1
            self.db.att.append({"id": rid, "student_id": params[0], "schedule_id": params[1], "camera_id": params[2],
                                "entry_type": params[3], "detected_at": params[-1]})
            self.lastrowid = rid
        elif q.startswith("UPDATE attendance_logs"):
            row = next(r for r in self.db.att if r["id"] == params[-1])
            if "SET detected_at" in q:
                row["detected_at"], row["camera_id"] = params[0], params[1]
            elif "SET entry_type" in q:
                row["entry_type"] = params[0]
            else:
                raise AssertionError(f"unexpected update: {q}")
        elif q.startswith("INSERT INTO events"):
            rid = len(self.db.events) + 1
            self.db.events.append({"id": rid, "key": params[0], "camera_id": params[1], "attendance_log_id": params[5]})
            self.lastrowid = rid
        else:
            raise AssertionError(f"unexpected SQL: {q}")


T0 = datetime(2026, 11, 17, 7, 31, 0)


def walkby(camera, seconds):
    return {"event_key": f"{camera}:seg:{seconds}", "camera_id": camera, "schedule_id": 3, "ppe_status": "COMPLIANT",
            "violations": [], "started_at": T0 + timedelta(seconds=seconds), "ended_at": T0 + timedelta(seconds=seconds + 2),
            "clip_path": "c.mp4", "clip_offset_ms": 2000, "boxes_path": "b.json", "face_crop_url": None,
            "person_crop_url": None}


KNOWN = {"kind": "known", "student_id": 7}


def run(monkeypatch, order):
    fake = FakeDB()
    monkeypatch.setattr(store, "db", fake)
    for camera, seconds in order:
        store.write_walkby(walkby(camera, seconds), KNOWN, [])
    return fake


def test_later_camera_written_first_still_one_attendance_row(monkeypatch):
    fake = run(monkeypatch, [(2, 5), (1, 2)])          # camera 2 at 07:31:05 is processed before camera 1 at 07:31:02
    assert len(fake.att) == 1, fake.att
    row = fake.att[0]
    assert row["detected_at"] == T0 + timedelta(seconds=2)   # the row keeps the EARLIEST sighting
    assert row["camera_id"] == 1
    assert row["entry_type"] == "entry"
    assert [e["attendance_log_id"] for e in fake.events] == [row["id"], row["id"]]   # both replays link the one row


def test_in_order_unchanged(monkeypatch):
    fake = run(monkeypatch, [(1, 2), (2, 5)])
    assert len(fake.att) == 1 and fake.att[0]["detected_at"] == T0 + timedelta(seconds=2)


def test_ten_minutes_apart_out_of_order_is_entry_then_reentry(monkeypatch):
    fake = run(monkeypatch, [(2, 600), (1, 0)])        # a real re-entry, but the later one was written first
    assert len(fake.att) == 2
    by_time = sorted(fake.att, key=lambda r: r["detected_at"])
    assert [r["entry_type"] for r in by_time] == ["entry", "re-entry"]
