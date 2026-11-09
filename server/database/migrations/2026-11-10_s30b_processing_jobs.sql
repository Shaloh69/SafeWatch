-- S3.0b (R-14): one row per finished MediaMTX recording segment. The watcher (AIserver
-- app/worker/watcher.py) inserts it; the single offline worker (python -m app.worker) claims queued rows
-- one at a time and turns them into `events`. A restart resumes: a row left in 'processing' by a crash
-- is queued again, and events are idempotent (events.event_key), so nothing is logged twice.
--   queued     finished segment inside a class window, waiting for the worker
--   processing the worker has it (exactly one at a time, AIserver single-worker rule)
--   done       processed; events_written / frames_processed / processing_ms / peak_rss_mb filled
--   failed     error set; retried while attempts < WORKER_MAX_ATTEMPTS
--   skipped    outside every class window (R-9): recorded for audit, never processed
-- ALL times in this table are local wall-clock in APP_TZ, set by the worker (no CURRENT_TIMESTAMP:
-- D-2 found that one mixes UTC into a local-time table). Backlog = queued + processing seconds of video.
-- Dev DB only until a yes for production (P2). Undo at the bottom.

CREATE TABLE IF NOT EXISTS processing_jobs (
    id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    segment_path     VARCHAR(255) NOT NULL,           -- relative to RECORDINGS_DIR: camera_1/2026-11-10_07-00-01-123456.mp4
    camera_id        INT UNSIGNED NOT NULL,
    schedule_id      INT UNSIGNED DEFAULT NULL,       -- the class window the segment overlaps most (R-10/R-11)
    segment_start    DATETIME(3)  NOT NULL,
    segment_end      DATETIME(3)  NOT NULL,
    state            ENUM('queued','processing','done','failed','skipped') NOT NULL DEFAULT 'queued',
    attempts         TINYINT UNSIGNED NOT NULL DEFAULT 0,
    error            VARCHAR(1000) DEFAULT NULL,
    events_written   INT UNSIGNED DEFAULT NULL,
    frames_processed INT UNSIGNED DEFAULT NULL,
    processing_ms    INT UNSIGNED DEFAULT NULL,
    peak_rss_mb      INT UNSIGNED DEFAULT NULL,
    enqueued_at      DATETIME(3)  NOT NULL,
    started_at       DATETIME(3)  DEFAULT NULL,
    finished_at      DATETIME(3)  DEFAULT NULL,
    UNIQUE KEY uq_segment_path (segment_path),
    INDEX idx_state_time (state, segment_start),
    INDEX idx_camera_time (camera_id, segment_start),
    CONSTRAINT fk_job_camera   FOREIGN KEY (camera_id)   REFERENCES cameras(id)   ON DELETE RESTRICT,
    CONSTRAINT fk_job_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL
);

-- UNDO:
--   DROP TABLE processing_jobs;
