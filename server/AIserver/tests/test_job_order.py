"""Owner 2026-11-18: with a backlog the worker takes the NEWEST recording first, so what was just walked past shows up
in minutes instead of hours (the 300 s same-sighting rule already handles out-of-order writes). JOB_ORDER=oldest
restores the old order. The DB call is captured, not executed."""
from app.worker import jobs


def captured(monkeypatch, order=None):
    seen = []

    def fake_q(sql, args=(), *, fetch=False, many=False):
        seen.append(" ".join(sql.split()))
        return [] if fetch else 0
    monkeypatch.setattr(jobs, "_q", fake_q)
    if order is None:
        monkeypatch.delenv("JOB_ORDER", raising=False)
    else:
        monkeypatch.setenv("JOB_ORDER", order)
    assert jobs.claim() is None
    return seen[0]


def test_newest_first_by_default(monkeypatch):
    assert captured(monkeypatch).endswith("ORDER BY state = 'failed', segment_start DESC LIMIT 1")


def test_oldest_first_on_request(monkeypatch):
    assert captured(monkeypatch, "oldest").endswith("ORDER BY state = 'failed', segment_start LIMIT 1")
