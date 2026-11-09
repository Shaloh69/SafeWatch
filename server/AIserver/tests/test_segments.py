"""S3.0b: which segments are finished, and which class each belongs to."""
from datetime import datetime
from zoneinfo import ZoneInfo

from app.worker import segments as S

TZ = "Asia/Manila"


def epoch(hms: str, day: str = "2026-11-10") -> float:
    return datetime.fromisoformat(f"{day}T{hms}").replace(tzinfo=ZoneInfo(TZ)).timestamp()


def seg(hms: str, last_write: str, size: int = 1000) -> dict:
    return {"name": f"2026-11-10_{hms.replace(':', '-')}-000000.mp4", "mtime": epoch(last_write), "size": size}


def test_parse_name_and_camera():
    assert S.parse_start("2026-11-10_07-00-01-123456.mp4") == datetime(2026, 11, 10, 7, 0, 1, 123456)
    assert S.parse_start("2026-11-10_07-00-01-123456.mp4.tmp") is None
    assert S.parse_start("notes.txt") is None
    assert S.camera_of("camera_12") == 12 and S.camera_of("live") is None


def test_segment_being_written_is_never_finished():
    files = [seg("07:00:00", "07:00:10"), seg("07:00:10", "07:00:20"), seg("07:00:20", "07:00:25")]
    out = S.finished(files, now_epoch=epoch("07:00:26"), quiet_s=30, tz=TZ)
    assert [f["name"][11:19] for f in out] == ["07-00-00", "07-00-10"]
    assert out[0]["end"] == datetime(2026, 11, 10, 7, 0, 10)


def test_newest_segment_finishes_after_quiet_period():
    files = [seg("08:59:50", "09:00:00")]
    assert S.finished(files, epoch("09:00:20"), 30, TZ) == []
    out = S.finished(files, epoch("09:00:30"), 30, TZ)
    assert len(out) == 1 and out[0]["end"] == datetime(2026, 11, 10, 9, 0, 0)


def test_empty_and_foreign_files_are_ignored():
    files = [seg("07:00:00", "07:00:01", size=0), {"name": "x.txt", "mtime": epoch("07:00:00"), "size": 5}]
    assert S.finished(files, epoch("08:00:00"), 30, TZ) == []


def test_end_capped_at_next_start():
    # a late close (mtime after the next segment began) never makes segments overlap
    files = [seg("07:00:00", "07:00:12"), seg("07:00:10", "07:00:20")]
    assert S.finished(files, epoch("07:00:21"), 30, TZ)[0]["end"] == datetime(2026, 11, 10, 7, 0, 10)


DAY = [
    {"id": 1, "camera_ids": "[1]", "start_time": "07:30:00", "end_time": "09:00:00"},
    {"id": 2, "camera_ids": "[1]", "start_time": "09:10:00", "end_time": "10:30:00"},
]


def t(hms: str) -> datetime:
    return datetime.fromisoformat(f"2026-11-10T{hms}")


def test_attribution_r10_r11_r9():
    assert S.attribute(t("07:00:00"), t("07:00:10"), DAY, 1, lead=30) == 1      # lead window (R-10)
    assert S.attribute(t("06:59:50"), t("07:00:00"), DAY, 1, lead=30) is None   # before it (R-9)
    assert S.attribute(t("08:55:00"), t("09:05:00"), DAY, 1, lead=30) in (1, 2)  # straddles the R-11 cut
    assert S.attribute(t("08:50:00"), t("09:02:00"), DAY, 1, lead=30) == 1      # mostly class 1
    assert S.attribute(t("09:00:00"), t("09:10:00"), DAY, 1, lead=30) == 2      # clipped lead of class 2
    assert S.attribute(t("11:00:00"), t("11:10:00"), DAY, 1, lead=30) is None   # lunch: skipped
    assert S.attribute(t("08:00:00"), t("08:10:00"), DAY, 2, lead=30) is None   # other camera
