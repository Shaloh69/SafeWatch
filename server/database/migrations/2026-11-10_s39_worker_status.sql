-- S3 / spec §3.10: the offline worker publishes that it is alive and the values it actually runs with.
-- R-28 (user, 2026-11-10): the worker runs on ANOTHER machine than the server PC, so the dashboards cannot see its
-- process; this row is how Camera health says "worker not running" and how Settings shows the effective detection
-- values (read-only: thresholds move only on measured calibration, CLAUDE.md).
-- One row per worker host (the single-worker rule means one row in practice). heartbeat_at / started_at are written
-- with the DATABASE's NOW() and aged with the database's NOW() too, so a remote worker's clock never matters.
-- `config` = JSON written by app/worker/status.py: backend, model, frame rates, every threshold with its calibration state.
-- Dev DB only until a yes for production (P2).

CREATE TABLE IF NOT EXISTS worker_status (
  worker_id      VARCHAR(64)  NOT NULL PRIMARY KEY,             -- host name of the machine running app.worker
  pid            INT          NULL,
  state          ENUM('starting', 'idle', 'processing', 'stopped') NOT NULL DEFAULT 'starting',
  current_job_id INT          NULL,                             -- processing_jobs.id while state = processing
  engines        VARCHAR(32)  NOT NULL,                         -- 'real' | 'fixture-truth' (regression runs)
  config         JSON         NOT NULL,
  started_at     DATETIME     NOT NULL,
  heartbeat_at   DATETIME     NOT NULL
);

-- Undo:
-- DROP TABLE worker_status;
