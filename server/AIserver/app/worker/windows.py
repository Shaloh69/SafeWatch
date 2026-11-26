"""Class detection windows, Python port of server/APIserver/src/services/classWindows.js (S3.0b).

The recorder (APIserver) and the processor (this worker) must agree on which class owns a second of
video, so the rules are identical and both ports are tested against server/shared/class-window-cases.json:

R-10: a class's window opens DETECTION_LEAD_MINUTES (default 30) before its start and closes at its end
      (7:00 -> 9:00 for a 7:30-9:00 class). End is exclusive.
R-11: on one camera, a class's lead window is clipped at the previous class's end, so back-to-back
      classes never overlap and every second belongs to at most one class.
R-9:  a second outside every window belongs to no class and is never processed.
"Now" comes from ONE configured zone (APP_TZ, default Asia/Manila), never from MySQL (D-2).
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

APP_TZ = os.getenv("APP_TZ", "Asia/Manila")


def lead_minutes() -> float:
    try:
        n = float(os.getenv("DETECTION_LEAD_MINUTES", "30"))
    except ValueError:
        return 30.0
    return n if n >= 0 else 30.0


def to_sec(t) -> int:
    """'HH:MM[:SS]' (or the timedelta mysql-connector returns for a TIME column) -> seconds of day."""
    if isinstance(t, timedelta):
        return int(t.total_seconds())
    parts = [int(float(p)) for p in str(t).split(":")]
    h, m, s = (parts + [0, 0])[:3]
    return h * 3600 + m * 60 + s


def local_now(at: datetime | None = None, tz: str = APP_TZ) -> tuple[str, int]:
    """(YYYY-MM-DD, second-of-day) of instant `at` (aware; default now) in zone `tz`."""
    at = at or datetime.now(timezone.utc)
    loc = at.astimezone(ZoneInfo(tz))
    return loc.strftime("%Y-%m-%d"), loc.hour * 3600 + loc.minute * 60 + loc.second


def wall_clock(epoch: float, tz: str = APP_TZ) -> datetime:
    """Unix time -> naive local wall-clock datetime in `tz` (the events/attendance convention, D-2)."""
    return datetime.fromtimestamp(epoch, ZoneInfo(tz)).replace(tzinfo=None)


def _camera_ids(s: dict) -> list[int]:
    v = s.get("camera_ids")
    if isinstance(v, (str, bytes)):
        v = json.loads(v or "[]")
    return [int(c) for c in v] if isinstance(v, list) else []


def windows_for(schedules: list[dict], lead: float | None = None) -> list[dict]:
    """One day's schedules -> one window per (class, camera):
    {schedule_id, camera_id, from, to} in seconds of the day,
    from = max(start - lead, previous class end on that camera, 0)."""
    lead = lead_minutes() if lead is None else lead
    by_camera: dict[int, list[dict]] = {}
    for s in schedules:
        for cam in _camera_ids(s):
            by_camera.setdefault(cam, []).append(
                {"id": int(s["id"]), "start": to_sec(s["start_time"]), "end": to_sec(s["end_time"])})
    out = []
    for cam, lst in by_camera.items():
        lst.sort(key=lambda c: c["start"])
        for c in lst:
            prev_end = max([0] + [p["end"] for p in lst if p is not c and p["end"] <= c["start"]])
            out.append({"schedule_id": c["id"], "camera_id": cam, "start": c["start"],
                        "from": max(c["start"] - int(lead * 60), prev_end, 0), "to": c["end"]})
    return out


def window_at(windows: list[dict], camera_id: int, sec: int) -> dict | None:
    """The window covering second-of-day `sec` on `camera_id` (from <= sec < to), or None."""
    return next((w for w in windows if w["camera_id"] == camera_id and w["from"] <= sec < w["to"]), None)


def windows_covering(windows: list[dict], camera_id: int, sec: int) -> list[dict]:
    """EVERY window covering `sec` on `camera_id`. Owner 2026-11-26: the entrance is shared, so classes of different
    teachers can run on one camera at the same time; pick_window() decides which one a walk-by belongs to."""
    return [w for w in windows if w["camera_id"] == camera_id and w["from"] <= sec < w["to"]]


def pick_window(candidates: list[dict], rostered: set[int] | frozenset = frozenset()) -> dict | None:
    """The class a walk-by belongs to when several run on the camera at once:
    1. a class whose roster lists the (recognised) student;
    2. otherwise / among those: the class that STARTED most recently (someone walking in at 8:55 while an 8:00-10:00
       class runs and a 9:00 class is in its lead time is arriving for the 9:00 one); ties by schedule id.
    One candidate = that one; none = None."""
    if not candidates:
        return None
    pool = [w for w in candidates if w["schedule_id"] in rostered] or candidates
    return max(pool, key=lambda w: (w.get("start", w["from"]), w["schedule_id"]))


def recording_cameras(windows: list[dict], sec: int) -> set[int]:
    return {w["camera_id"] for w in windows if w["from"] <= sec < w["to"]}


def best_window(windows: list[dict], camera_id: int, from_sec: int, to_sec_: int) -> dict | None:
    """The window on `camera_id` that overlaps [from_sec, to_sec_) the most, or None (R-9).
    Used for a recording segment, which can straddle a back-to-back boundary (R-11): the job is filed
    under the class it overlaps most; each walk-by inside it is attributed by its own time."""
    best, best_overlap = None, 0
    for w in windows:
        if w["camera_id"] != camera_id:
            continue
        overlap = min(w["to"], to_sec_) - max(w["from"], from_sec)
        if overlap > best_overlap:
            best, best_overlap = w, overlap
    return best
