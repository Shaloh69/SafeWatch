"""MediaMTX recording segments -> processing jobs (S3.0b). Pure functions: no DB, no clock of their own.

Layout (deploy/server-pc/mediamtx.yml): <RECORDINGS_DIR>/camera_<id>/<%Y-%m-%d_%H-%M-%S-%f>.mp4, fmp4.
The name is the segment's start in the recorder's local time; SEGMENT_TZ (default APP_TZ) says which
zone that is. MediaMTX appends a 1 s fmp4 part while it records, so:

A segment is FINISHED when
  (a) a later segment exists in the same camera folder (MediaMTX moved on), or
  (b) it is the newest one and nothing was written to it for `quiet_s` seconds (the path stopped
      recording: class window ended, or the stream dropped).
Never the file still being written. Its end = its last write (mtime), capped at the next segment's start.
"""
from __future__ import annotations

import re
from datetime import datetime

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


def finished(files: list[dict], now_epoch: float, quiet_s: float, tz: str = W.APP_TZ) -> list[dict]:
    """files: [{name, mtime (epoch), size}] of ONE camera folder.
    -> [{name, start, end}] (naive local datetimes) for the finished segments only, oldest first."""
    segs = sorted(
        ({**f, "start": parse_start(f["name"])} for f in files if parse_start(f["name"]) and f["size"] > 0),
        key=lambda f: f["start"])
    out = []
    for i, f in enumerate(segs):
        last_write = W.wall_clock(f["mtime"], tz)
        if i + 1 < len(segs):
            end = min(last_write, segs[i + 1]["start"])
        elif now_epoch - f["mtime"] >= quiet_s:
            end = last_write
        else:
            continue  # newest segment, still being written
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
