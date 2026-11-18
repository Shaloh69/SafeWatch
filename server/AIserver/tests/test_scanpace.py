"""2026-11-18 production incident: the recordings share dropped, watcher.scan() raised inside the worker loop and the
worker died; and scanning before every job cost ~30 s per job. ScanPacer paces, guards and times out the scan."""
import threading
import time

from app.worker.scanpace import ScanPacer


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_scans_at_most_every_interval():
    calls = []
    clk = Clock()
    p = ScanPacer(lambda: calls.append(1), interval_s=60, timeout_s=5, clock=clk)
    assert p.run() == "ok"
    clk.t = 30
    assert p.run() == "skipped"          # between jobs, no re-scan of the share
    clk.t = 61
    assert p.run() == "ok"
    assert len(calls) == 2


def test_a_failing_scan_is_reported_not_raised():
    def boom():
        raise OSError("[WinError 64] The specified network name is no longer available")
    p = ScanPacer(boom, interval_s=0, timeout_s=5)
    assert p.run() == "failed"           # the worker keeps running
    assert p.run() == "failed" and p.failures == 2


def test_a_hung_scan_returns_hung_within_the_timeout():
    release = threading.Event()
    p = ScanPacer(lambda: release.wait(10), interval_s=0, timeout_s=0.3)
    t0 = time.monotonic()
    assert p.run() == "hung"
    assert time.monotonic() - t0 < 2
    release.set()


def test_worker_loop_uses_the_pacer_not_a_bare_scan():
    src = open(__import__("app.worker.__main__", fromlist=["x"]).__file__, encoding="utf-8").read()
    assert "pacer.run()" in src and "watcher.scan()" not in src.split("pacer = ScanPacer")[1]
