"""S3.0b watcher over SMB (R-28): the worker's clock and the recorder's file mtimes come from different PCs.

If the worker's clock runs ahead of the recorder's, a segment still being written can LOOK quiet by mtime.
The newest segment must therefore also keep the same size for quiet_s, measured on the worker's own
monotonic clock, before it is queued. Real files in a temp folder, the DB calls stubbed.
"""
import os
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from app.worker import watcher

TZ = "Asia/Manila"
DAY = [{"id": 7, "camera_ids": "[1]", "start_time": "07:30:00", "end_time": "09:00:00"}]


def epoch(hms: str) -> float:
    return datetime.fromisoformat(f"2026-11-10T{hms}").replace(tzinfo=ZoneInfo(TZ)).timestamp()


@pytest.fixture
def rig(tmp_path, monkeypatch):
    cam = tmp_path / "camera_1"
    cam.mkdir()
    queued: list[dict] = []
    monkeypatch.setattr(watcher.jobs, "known_paths", lambda cid: {r["segment_path"] for r in queued})
    monkeypatch.setattr(watcher.jobs, "camera_exists", lambda cid: True)
    monkeypatch.setattr(watcher.jobs, "schedules_on", lambda date: DAY)
    monkeypatch.setattr(watcher.jobs, "enqueue", lambda rows: queued.extend(rows) or len(rows))
    monkeypatch.setattr(watcher, "SEGMENT_TZ", TZ)
    clock = {"t": 1000.0}
    monkeypatch.setattr(watcher, "_clock", lambda: clock["t"], raising=False)
    if hasattr(watcher, "_hold"):
        monkeypatch.setattr(watcher, "_hold", watcher.segments.SizeHold())
    return cam, queued, clock


def write(path, size: int, mtime: float):
    with open(path, "ab") as f:
        f.write(b"\0" * (size - (path.stat().st_size if path.exists() else 0)))
    os.utime(path, (mtime, mtime))


def test_growing_segment_with_old_mtime_is_not_queued(rig):
    cam, queued, clock = rig
    seg = cam / "2026-11-10_07-00-00-000000.mp4"
    now = epoch("07:10:00")
    old = now - 120            # the recorder's clock is 2 min behind: the live file looks quiet by mtime

    write(seg, 1000, old)
    assert watcher.scan(cam.parent, now_epoch=now, quiet_s=30) == []      # first sight: size unknown
    clock["t"] += 15
    write(seg, 2000, old)                                                  # still growing
    assert watcher.scan(cam.parent, now_epoch=now + 15, quiet_s=30) == []
    clock["t"] += 15
    assert watcher.scan(cam.parent, now_epoch=now + 30, quiet_s=30) == []  # unchanged for 15 s only
    clock["t"] += 20
    rows = watcher.scan(cam.parent, now_epoch=now + 50, quiet_s=30)        # unchanged for 35 s: finished
    assert [r["segment_path"] for r in rows] == ["camera_1/2026-11-10_07-00-00-000000.mp4"]
    assert rows[0]["state"] == "queued" and rows[0]["schedule_id"] == 7
    assert watcher.waiting() == 0


def test_held_segment_is_reported_as_waiting(rig):
    cam, queued, clock = rig
    write(cam / "2026-11-10_07-00-00-000000.mp4", 1000, epoch("07:00:10"))
    assert watcher.scan(cam.parent, now_epoch=epoch("08:00:00"), quiet_s=30) == []
    assert watcher.waiting() == 1      # --drain must not exit while this is held


def test_older_segments_still_queue_on_first_sight(rig):
    # a later segment exists -> MediaMTX moved on; no clock or size check needed
    cam, queued, clock = rig
    write(cam / "2026-11-10_07-00-00-000000.mp4", 1000, epoch("07:00:10"))
    write(cam / "2026-11-10_07-00-10-000000.mp4", 500, epoch("07:00:12"))
    rows = watcher.scan(cam.parent, now_epoch=epoch("07:00:13"), quiet_s=30)
    assert [r["segment_path"][-30:] for r in rows] == ["2026-11-10_07-00-00-000000.mp4"]
