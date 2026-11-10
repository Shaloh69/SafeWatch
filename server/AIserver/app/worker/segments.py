"""MediaMTX recording segments -> processing jobs (S3.0b). Pure functions: no DB, no clock of their own.

Layout (deploy/server-pc/mediamtx.yml): <RECORDINGS_DIR>/camera_<id>/<%Y-%m-%d_%H-%M-%S-%f>.mp4, fmp4.
The name is the segment's start in the recorder's local time; SEGMENT_TZ (default APP_TZ) says which
zone that is. MediaMTX appends a 1 s fmp4 part while it records, so:

A segment is FINISHED when
  (a) a later segment exists in the same camera folder (MediaMTX moved on), or
  (b) it is the newest one and nothing was written to it for `quiet_s` seconds (the path stopped
      recording: class window ended, or the stream dropped), AND, when the caller passes `steady`, its
      size has not changed for `quiet_s` on the WORKER's own clock (SizeHold). (b) alone compares the
      worker's clock with an mtime set by the recorder's clock; over SMB those are different PCs, and a
      worker clock running ahead would make the file being written look quiet (R-28).
Never the file still being written. Its end = its last write (mtime), capped at the next segment's start.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Callable

from app.worker import windows as W

SEGMENT_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})-(\d{6})\.mp4$")
CAMERA_RE = re.compile(r"^camera_(\d+)$")


def parse_start(name: str) -> datetime | None:
    m = SEGMENT_RE.match(name)
    if not m:
        return None
    y, mo, d, h, mi, s, us = (int(g) for g in m.groups())
    return datetime(y, mo, d, h, mi, s, us)


def camera_of(dirname: str) -> int | None:
    m = CAMERA_RE.match(dirname)
    return int(m.group(1)) if m else None


class SizeHold:
    """Remembers each newest segment's size and since when (worker monotonic clock) it has had it.
    steady(key, size, now) is True once the size has been unchanged for hold_s. No cross-PC clock."""

    def __init__(self) -> None:
        self._seen: dict[str, tuple[int, float]] = {}

    def steady(self, key: str, size: int, now: float, hold_s: float) -> bool:
        prev = self._seen.get(key)
        if prev is None or prev[0] != size:
            self._seen[key] = (size, now)
            return False
        return now - prev[1] >= hold_s

    def keep_only(self, keys: set[str]) -> None:
        """Forget files that are no longer anyone's newest segment (bounded memory)."""
        self._seen = {k: v for k, v in self._seen.items() if k in keys}


def finished(files: list[dict], now_epoch: float, quiet_s: float, tz: str = W.APP_TZ,
             steady: Callable[[dict], bool] | None = None) -> list[dict]:
    """files: [{name, mtime (epoch), size}] of ONE camera folder. steady(file) -> bool: the newest file's
    size has held still long enough (see SizeHold); called for the newest file on every pass, so the
    hold starts at the first sight of its final size. None = mtime rule only.
    -> [{name, start, end}] (naive local datetimes) for the finished segments only, oldest first."""
    segs = sorted(
        ({**f, "start": parse_start(f["name"])} for f in files if parse_start(f["name"]) and f["size"] > 0),
        key=lambda f: f["start"])
    out = []
    for i, f in enumerate(segs):
        last_write = W.wall_clock(f["mtime"], tz)
        if i + 1 < len(segs):
            end = min(last_write, segs[i + 1]["start"])
        else:
            held = steady(f) if steady else True    # always called: records the size
            if not (held and now_epoch - f["mtime"] >= quiet_s):
                continue  # newest segment, maybe still being written
            end = last_write
        out.append({"name": f["name"], "start": f["start"], "end": max(end, f["start"])})
    return out


def sec_of_day(dt: datetime) -> int:
    return dt.hour * 3600 + dt.minute * 60 + dt.second


def attribute(start: datetime, end: datetime, day_schedules: list[dict], camera_id: int,
              lead: float | None = None) -> int | None:
    """schedule_id of the class window this segment overlaps most on this camera, or None (R-9: skip).
    `day_schedules` are the schedules of start's date. A segment crossing midnight is cut at 24:00."""
    to = sec_of_day(end) if end.date() == start.date() else 24 * 3600
    w = W.best_window(W.windows_for(day_schedules, lead), camera_id, sec_of_day(start), max(to, sec_of_day(start) + 1))
    return w["schedule_id"] if w else None
