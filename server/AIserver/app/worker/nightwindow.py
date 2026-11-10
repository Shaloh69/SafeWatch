"""R-28 (user, 2026-11-11): the production worker runs on gk, a guest PC, only at NIGHT.

WORKER_WINDOW="HH:MM-HH:MM" in APP_TZ (e.g. "19:00-06:00", may cross midnight); unset/""/"always" = always on.
Outside the window the worker claims no new job and exits cleanly, so its ~1 GB goes back to the host; a job already
running when the window closes is finished (segments are at most an hour). A malformed value is REFUSED at start: on a
shared PC a typo must not silently mean "run all day". Pure functions; minutes are minutes since local midnight.
"""
from __future__ import annotations

import re

SPEC_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$")


def parse(spec: str | None) -> tuple[int, int] | None:
    if spec is None or spec.strip().lower() in ("", "always"):
        return None
    mt = SPEC_RE.match(spec.strip())
    if not mt:
        raise ValueError(f"WORKER_WINDOW={spec!r}: expected HH:MM-HH:MM (e.g. 19:00-06:00) or 'always'")
    h1, m1, h2, m2 = (int(g) for g in mt.groups())
    return h1 * 60 + m1, h2 * 60 + m2


def inside(spec: str | None, minute: int) -> bool:
    w = parse(spec)
    if w is None:
        return True
    start, end = w
    if start == end:
        return True                        # "19:00-19:00" = the whole day
    if start < end:
        return start <= minute < end
    return minute >= start or minute < end  # crosses midnight


def minutes_until_start(spec: str | None, minute: int) -> int:
    """0 when inside the window (or always on), else minutes until it next opens."""
    if inside(spec, minute):
        return 0
    start, _ = parse(spec)
    return (start - minute) % (24 * 60)
