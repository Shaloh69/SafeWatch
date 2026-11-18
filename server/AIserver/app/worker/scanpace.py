"""Watcher pacing + guard for the worker loop (2026-11-18, production incident).

Seen in production: the recordings folder is an SMB share on another PC. When the share dropped (gk, 02:18-02:26)
`watcher.scan()` raised inside the worker loop and killed the worker (exit 1); and because the loop scanned the whole
share before EVERY job, a backlog of tiny segments cost ~30 s per job. Now:
  - scan at most every `interval_s` (the queue is still drained in between);
  - a scan that raises is logged and retried next time (never fatal);
  - a scan that hangs longer than `timeout_s` (a stuck SMB call cannot be interrupted in Python) is reported as
    'hung', and the worker exits so its run script starts it again with fresh share connections.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Callable

logger = logging.getLogger("safewatch.worker")


class ScanPacer:
    def __init__(self, scan: Callable[[], object], interval_s: float = 60.0, timeout_s: float = 300.0,
                 clock: Callable[[], float] = time.monotonic):
        self.scan, self.interval_s, self.timeout_s, self.clock = scan, interval_s, timeout_s, clock
        self.last: float | None = None
        self.failures = 0

    def due(self) -> bool:
        return self.last is None or self.clock() - self.last >= self.interval_s

    def run(self, force: bool = False) -> str:
        """'skipped' (not due) | 'ok' | 'failed' (raised, logged) | 'hung' (still running after timeout_s)."""
        if not force and not self.due():
            return "skipped"
        self.last = self.clock()
        box: dict = {}

        def target():
            try:
                self.scan()
                box["ok"] = True
            except Exception as e:   # noqa: BLE001 - any scan error is reported, never fatal
                box["err"] = e

        t = threading.Thread(target=target, name="watcher-scan", daemon=True)
        t.start()
        t.join(self.timeout_s)
        if t.is_alive():
            logger.error(f"watcher scan still running after {self.timeout_s:.0f} s (recordings share stuck?)")
            return "hung"
        if "err" in box:
            self.failures += 1
            logger.error(f"watcher scan failed ({self.failures} in a row): {type(box['err']).__name__}: {box['err']}")
            return "failed"
        self.failures = 0
        return "ok"
