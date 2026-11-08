-- S3.0 (R-14 / R-15): one EVENT per walk-by, written by the offline worker (one segment at a time).
-- The clip (H.264 mp4, ~2 s pre-roll .. ~2 s post-roll) and its per-frame box JSON live on PRIVATE
-- local disk under CLIPS_DIR and are served only through authenticated APIserver routes (R-4).
-- Boxes are drawn in the browser (R-15); labels are resolved from the DB at read time, so naming an
-- Unknown relabels every past clip without re-encoding.
-- Times are local wall-clock, the same convention as attendance_logs.detected_at (D-2, PROGRESS).
-- Dev DB only until a yes for Aiven (P2). Undo at the bottom.

CREATE TABLE IF NOT EXISTS events (
    id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    event_key             VARCHAR(191) NOT NULL,          -- idempotency: "<camera>:<segment>:<track>"
    camera_id             INT UNSIGNED NOT NULL,
    schedule_id           INT UNSIGNED DEFAULT NULL,      -- NULL = outside any class window (never shown to teachers)
    student_id            INT UNSIGNED DEFAULT NULL,      -- recognised student
    unknown_detection_id  INT UNSIGNED DEFAULT NULL,      -- or the Unknown row this walk-by created/updated
    attendance_log_id     INT UNSIGNED DEFAULT NULL,      -- attendance row this walk-by wrote (if any)
    ppe_status            ENUM('COMPLIANT','NON_COMPLIANT','UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    violations            JSON         DEFAULT NULL,
    started_at            DATETIME(3)  NOT NULL,          -- first frame the walker is tracked
    ended_at              DATETIME(3)  NOT NULL,          -- last frame the walker is tracked
    clip_path             VARCHAR(500) NOT NULL,          -- relative to CLIPS_DIR
    clip_offset_ms        INT UNSIGNED NOT NULL DEFAULT 0,-- where started_at falls inside the clip (pre-roll)
    boxes_path            VARCHAR(500) NOT NULL,          -- relative to CLIPS_DIR (per-frame box JSON)
    face_crop_url         VARCHAR(500) DEFAULT NULL,
    person_crop_url       VARCHAR(500) DEFAULT NULL,
    created_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_event_key (event_key),
    INDEX idx_schedule_time (schedule_id, started_at),
    INDEX idx_camera_time (camera_id, started_at),
    CONSTRAINT fk_event_camera     FOREIGN KEY (camera_id)            REFERENCES cameras(id)            ON DELETE RESTRICT,
    CONSTRAINT fk_event_schedule   FOREIGN KEY (schedule_id)          REFERENCES schedules(id)          ON DELETE SET NULL,
    CONSTRAINT fk_event_student    FOREIGN KEY (student_id)           REFERENCES students(id)           ON DELETE SET NULL,
    CONSTRAINT fk_event_unknown    FOREIGN KEY (unknown_detection_id) REFERENCES unknown_detections(id) ON DELETE SET NULL,
    CONSTRAINT fk_event_attendance FOREIGN KEY (attendance_log_id)    REFERENCES attendance_logs(id)    ON DELETE SET NULL
);

-- UNDO:
--   DROP TABLE events;
