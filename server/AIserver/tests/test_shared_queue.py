"""Owner 2026-11-19: "split them more, make the pc that is slower give more work to the other, dynamic".
JOB_QUEUE=shared: both workers take the NEWEST job of ANY camera (the faster PC simply takes more), the claim is atomic
(two workers never get one job) and a starting worker never re-queues a job another LIVE worker is processing.
DB calls are captured, not executed."""
from app.worker import jobs


def fake_db(monkeypatch, responses, *, shared=True, cams="2"):
    """responses: what each successive _q call returns (rows for a SELECT, a rowcount for an UPDATE)."""
    seen, it = [], iter(responses)

    def fake_q(sql, args=(), *, fetch=False, many=False):
        seen.append((" ".join(sql.split()), tuple(args)))
        return next(it, [] if fetch else 0)
    monkeypatch.setattr(jobs, "_q", fake_q)
    monkeypatch.setenv("WORKER_CAMERAS", cams)
    if shared:
        monkeypatch.setenv("JOB_QUEUE", "shared")
    else:
        monkeypatch.delenv("JOB_QUEUE", raising=False)
    return seen


JOB = {"id": 7, "state": "queued", "attempts": 0, "camera_id": 1}


def test_shared_claim_takes_any_camera(monkeypatch):
    seen = fake_db(monkeypatch, [[JOB], 1], cams="2")
    assert jobs.claim()["id"] == 7          # a camera-1 job, claimed by the camera-2 worker
    assert "camera_id IN" not in seen[0][0]


def test_own_queue_still_filters_by_camera(monkeypatch):
    seen = fake_db(monkeypatch, [[]], shared=False, cams="2")
    assert jobs.claim() is None
    assert "AND camera_id IN (%s)" in seen[0][0]


def test_claim_is_atomic_and_retries_when_the_other_worker_won(monkeypatch):
    other = {"id": 8, "state": "queued", "attempts": 0, "camera_id": 2}
    # 1st candidate taken by the other worker in between (UPDATE changes 0 rows) -> next candidate is won
    seen = fake_db(monkeypatch, [[JOB], 0, [other], 1])
    assert jobs.claim()["id"] == 8
    updates = [s for s in seen if s[0].startswith("UPDATE")]
    assert len(updates) == 2
    for sql, args in updates:
        assert "WHERE id = %s AND state = %s AND attempts = %s" in sql
    assert updates[0][1][-3:] == (7, "queued", 0)


def test_claim_gives_up_after_repeated_losses(monkeypatch):
    seen = fake_db(monkeypatch, [[JOB], 0] * 10)
    assert jobs.claim() is None
    assert sum(1 for s in seen if s[0].startswith("SELECT")) == jobs.CLAIM_TRIES


def test_shared_requeue_skips_jobs_of_live_workers(monkeypatch):
    seen = fake_db(monkeypatch, [0])
    jobs.requeue_stale("vf-desktop")
    sql, args = seen[0]
    assert "camera_id IN" not in sql
    assert "id NOT IN (SELECT current_job_id FROM worker_status WHERE worker_id <> %s" in sql
    assert "heartbeat_at > NOW() - INTERVAL %s SECOND" in sql
    assert "started_at < %s" in sql          # a job claimed moments ago (heartbeat not written yet) is left alone
    assert args[0] == "vf-desktop"


def test_own_requeue_unchanged(monkeypatch):
    seen = fake_db(monkeypatch, [0], shared=False, cams="2,3")
    jobs.requeue_stale("gk")
    sql, args = seen[0]
    assert sql.endswith("WHERE state = 'processing' AND camera_id IN (%s, %s)") and args == (2, 3)
