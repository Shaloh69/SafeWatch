"""Owner 2026-11-26: "The Area Entrance has huge use so multiple classes could happen on the same time". Classes of
different teachers may share one camera at overlapping times; each walk-by must land in the right running class:
the class whose roster lists the recognised student, else the class that started most recently. Pure functions +
the roster query (DB captured, not executed)."""
from pathlib import Path

from app.worker import jobs
from app.worker import windows as W


def day(*classes):
    """(id, cameras, 'HH:MM', 'HH:MM') -> a day's schedule rows, then its windows with a 30-min lead."""
    rows = [{"id": i, "camera_ids": cams, "start_time": f"{a}:00", "end_time": f"{b}:00"} for i, cams, a, b in classes]
    return W.windows_for(rows, lead=30)


def sec(hhmm):
    h, m = map(int, hhmm.split(":"))
    return h * 3600 + m * 60


def test_overlapping_classes_on_one_camera_all_cover_the_moment():
    ws = day((1, [7], "08:00", "10:00"), (2, [7], "09:00", "10:30"), (3, [8], "09:00", "10:00"))
    got = sorted(w["schedule_id"] for w in W.windows_covering(ws, 7, sec("09:15")))
    assert got == [1, 2]                                   # camera 8's class is not a candidate
    assert sorted(w["schedule_id"] for w in W.windows_covering(ws, 7, sec("08:40"))) == [1, 2]   # 2 is in its lead time


def test_roster_decides_first():
    ws = day((1, [7], "08:00", "10:00"), (2, [7], "09:00", "10:30"))
    cands = W.windows_covering(ws, 7, sec("09:15"))
    assert W.pick_window(cands, {1})["schedule_id"] == 1   # on class 1's list, even though class 2 started later
    assert W.pick_window(cands, {2})["schedule_id"] == 2


def test_without_a_roster_match_the_latest_started_class_wins():
    ws = day((1, [7], "08:00", "10:00"), (2, [7], "09:00", "10:30"))
    # 08:55: class 2 is in its lead time (starts 09:00) -> someone arriving now is coming for class 2
    assert W.pick_window(W.windows_covering(ws, 7, sec("08:55")), set())["schedule_id"] == 2
    assert W.pick_window(W.windows_covering(ws, 7, sec("09:30")), set())["schedule_id"] == 2
    # only class 1 is on: no choice to make
    assert W.pick_window(W.windows_covering(ws, 7, sec("08:10")), set())["schedule_id"] == 1


def test_on_both_rosters_falls_back_to_latest_start_among_them():
    ws = day((1, [7], "08:00", "10:00"), (2, [7], "09:00", "10:30"), (3, [7], "09:10", "11:00"))
    cands = W.windows_covering(ws, 7, sec("09:20"))
    assert W.pick_window(cands, {1, 2})["schedule_id"] == 2   # 3 started later but the student is not on its list


def test_nothing_covering_is_none():
    assert W.pick_window([], {1}) is None


def test_rostered_query(monkeypatch):
    seen = []
    monkeypatch.setattr(jobs, "_q", lambda sql, args=(), fetch=False, many=False: seen.append((" ".join(sql.split()), args)) or [{"schedule_id": 2}])
    assert jobs.rostered([1, 2], 55) == {2}
    sql, args = seen[0]
    assert "FROM schedule_students WHERE student_id = %s AND schedule_id IN (%s, %s)" in sql and args == (55, 1, 2)
    assert jobs.rostered([], 55) == set() and len(seen) == 1   # no candidates: no query


def test_process_picks_by_roster_only_for_known_students():
    src = (Path(jobs.__file__).parent / "process.py").read_text(encoding="utf-8")
    assert "W.windows_covering(" in src and "W.pick_window(" in src
    assert 'jobs.rostered(' in src and 'ident.get("kind") == "known"' in src
