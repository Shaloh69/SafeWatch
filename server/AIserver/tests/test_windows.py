"""S3.0b: the Python port of classWindows.js, on the SAME cases as the Node test
(server/shared/class-window-cases.json), so recorder and processor agree on R-9/R-10/R-11."""
from datetime import datetime

from app.worker import windows as W


def test_window_at_cases(window_cases):
    lead = window_cases["lead"]
    for c in window_cases["windowAt"]:
        w = W.windows_for(window_cases["days"][c["day"]], lead)
        got = W.window_at(w, c["camera"], W.to_sec(c["at"]))
        assert (got["schedule_id"] if got else None) == c["expect"], c["why"]


def test_window_from_cases(window_cases):
    for c in window_cases["windowFrom"]:
        w = W.windows_for(window_cases["days"][c["day"]], window_cases["lead"])
        one = next(x for x in w if x["schedule_id"] == c["schedule"] and x["camera_id"] == c["camera"])
        assert one["from"] == W.to_sec(c["from"]), c["why"]


def test_recording_cases(window_cases):
    for c in window_cases["recording"]:
        w = W.windows_for(window_cases["days"][c["day"]], window_cases["lead"])
        assert sorted(W.recording_cameras(w, W.to_sec(c["at"]))) == c["expect"]


def test_local_now_cases(window_cases):
    for c in window_cases["localNow"]:
        at = datetime.fromisoformat(c["utc"].replace("Z", "+00:00"))
        assert W.local_now(at, c["tz"]) == (c["date"], W.to_sec(c["time"])), c["why"]


def test_time_column_as_timedelta():
    # mysql-connector returns TIME columns as timedelta, not strings
    from datetime import timedelta
    assert W.to_sec(timedelta(hours=7, minutes=30)) == W.to_sec("07:30:00")
