"""Owner 2026-11-18: a second worker on the SafeWatch server, split by camera (WORKER_CAMERAS). Each worker claims,
re-queues and scans only its own cameras; the attendance lookups lock, so two workers never write two rows for one
person seen by both cameras at once. DB calls are captured, not executed."""
from pathlib import Path

from app.worker import jobs, watcher


def capture(monkeypatch, cams):
    seen = []

    def fake_q(sql, args=(), *, fetch=False, many=False):
        seen.append((" ".join(sql.split()), tuple(args)))
        return [] if fetch else 0
    monkeypatch.setattr(jobs, "_q", fake_q)
    if cams is None:
        monkeypatch.delenv("WORKER_CAMERAS", raising=False)
    else:
        monkeypatch.setenv("WORKER_CAMERAS", cams)
    return seen


def test_claim_takes_only_my_cameras(monkeypatch):
    seen = capture(monkeypatch, "1")
    jobs.claim()
    sql, args = seen[0]
    assert "AND camera_id IN (%s)" in sql and args[-1] == 1


def test_requeue_only_my_cameras(monkeypatch):
    seen = capture(monkeypatch, "2,3")
    jobs.requeue_stale()
    sql, args = seen[0]
    assert sql.endswith("WHERE state = 'processing' AND camera_id IN (%s, %s)") and args == (2, 3)


def test_unset_means_every_camera(monkeypatch):
    seen = capture(monkeypatch, None)
    jobs.claim(); jobs.requeue_stale()
    assert all("camera_id IN" not in s for s, _ in seen)


def test_scan_skips_other_workers_camera_folders(monkeypatch, tmp_path):
    for c in ("camera_1", "camera_2"):
        (tmp_path / c).mkdir()
        (tmp_path / c / "2026-11-18_10-00-00-000000.mp4").write_bytes(b"x" * 10)
    monkeypatch.setenv("WORKER_CAMERAS", "2")
    monkeypatch.setattr(jobs, "known_paths", lambda cam: set())
    # finished() is called once per scanned camera folder: record which ones were read
    read = []
    monkeypatch.setattr(watcher.segments, "finished", lambda files, *a, **k: read.append(len(files)) or [])
    watcher.scan(tmp_path, now_epoch=0)
    assert read == [1]            # only camera_2's folder


def test_attendance_lookups_lock():
    src = (Path(jobs.__file__).parent / "store.py").read_text(encoding="utf-8")
    assert src.count("LIMIT 1 FOR UPDATE") >= 2
