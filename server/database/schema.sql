-- ============================================================
-- SafeWatch — MySQL Schema (Aiven)
-- Run this once to initialise the database
-- ============================================================

CREATE DATABASE IF NOT EXISTS safewatch CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE safewatch;

-- ------------------------------------------------------------
-- cameras
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cameras (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(100)  NOT NULL,
    location    VARCHAR(255)  NOT NULL,
    stream_url  VARCHAR(500)  DEFAULT NULL,
    status      ENUM('online','offline','error') NOT NULL DEFAULT 'offline',
    entrance_region TEXT      NULL DEFAULT NULL,  -- D-18: normalised polygon JSON; NULL = whole frame
    created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- admin_users
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_users (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(150)  NOT NULL,
    email         VARCHAR(255)  NOT NULL UNIQUE,
    password_hash VARCHAR(255)  NOT NULL,
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- teachers
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS teachers (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(150)  NOT NULL,
    email         VARCHAR(255)  NOT NULL UNIQUE,
    password_hash VARCHAR(255)  NOT NULL,
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- students
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name                VARCHAR(150)  NOT NULL DEFAULT 'Unknown',
    student_number      VARCHAR(50)   DEFAULT NULL UNIQUE,
    enrolled_by         INT UNSIGNED  DEFAULT NULL,  -- teacher who named them
    first_seen_camera   INT UNSIGNED  DEFAULT NULL,
    thumbnail_url       VARCHAR(500)  DEFAULT NULL,  -- Supabase URL
    is_enrolled         TINYINT(1)    NOT NULL DEFAULT 0,
    created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (enrolled_by)       REFERENCES teachers(id) ON DELETE SET NULL,
    FOREIGN KEY (first_seen_camera) REFERENCES cameras(id)  ON DELETE SET NULL
);

-- ------------------------------------------------------------
-- face_embeddings
-- Stores InsightFace 512-dim vectors as JSON.
-- Shared across all cameras — one student, many embeddings
-- (multiple angles improve recognition accuracy).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS face_embeddings (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    student_id  INT UNSIGNED NOT NULL,
    embedding   JSON         NOT NULL,   -- float[512]
    source_url  VARCHAR(500) DEFAULT NULL, -- Supabase clip/frame URL used for enrollment
    -- SAFEWATCH_MODEL_TRAINING.md C1a: enrollment should mirror the real
    -- capture geometry (front/down/left/right/no_glasses), not one clean
    -- frontal photo. Nullable -- embeddings created from an unknown-face
    -- enrollment (routes/unknowns.js) don't know their angle, only
    -- deliberate multi-angle enrollment captures do.
    angle       ENUM('front','down','left','right','no_glasses','other') DEFAULT NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    INDEX idx_student (student_id)
);

-- ------------------------------------------------------------
-- schedules
-- Created by admin, assigned to a teacher.
-- camera_ids: JSON array of camera IDs active for this session.
-- ------------------------------------------------------------
-- R-22 (2026-11-09): departments and subjects with EDP codes (Figma Schedules/Database).
-- Shift is derived from schedules.start_time (< 12:00 = Morning). Existing DBs:
-- migrations/2026-11-09_r22_departments_subjects.sql
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(150) NOT NULL UNIQUE,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS subjects (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    department_id  INT UNSIGNED NOT NULL,
    code           VARCHAR(30)  NOT NULL,
    title          VARCHAR(150) NOT NULL,
    edp_code       VARCHAR(20)  NOT NULL UNIQUE,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT,
    INDEX idx_department (department_id)
);

INSERT IGNORE INTO departments (name) VALUES
    ('Mechanical Engineering'), ('Marine Engineering'), ('Industrial Engineering');

-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schedules (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    teacher_id  INT UNSIGNED  NOT NULL,
    subject_id  INT UNSIGNED  DEFAULT NULL,  -- R-22
    class_name  VARCHAR(150)  NOT NULL,
    session_date DATE         NOT NULL,
    start_time  TIME          NOT NULL,
    end_time    TIME          NOT NULL,
    camera_ids  JSON          NOT NULL,  -- e.g. [1, 2, 3]
    created_by  INT UNSIGNED  DEFAULT NULL,
    created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
    CONSTRAINT fk_schedule_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
    INDEX idx_teacher_date (teacher_id, session_date)
);

-- ------------------------------------------------------------
-- attendance_logs
-- One row per camera appearance per student per schedule.
-- Multiple rows if student leaves and re-enters.
-- ppe_status mirrors AIserver response.
--
-- STORAGE FLAG (SAFEWATCH_MODEL_TRAINING.md C1b, not resolved here): the
-- face_crop_url/person_crop_url columns below double the image footprint
-- per detection (two crops instead of one thumbnail, for known matches now
-- too, not just unknowns) -- this feeds directly into the retention policy
-- decision already open in SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.1a. Not
-- re-solved here, just noting the volume assumption behind that decision
-- just got bigger. Same applies to unknown_detections below.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_logs (
    id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    student_id   INT UNSIGNED NOT NULL,
    schedule_id  INT UNSIGNED NOT NULL,
    -- Nullable: a manual mark (source='manual' below) has no camera sighting
    -- behind it at all. SAFEWATCH_MODEL_TRAINING.md C1a: "Give teachers a
    -- fast manual-mark path for stragglers... don't let 'not detected'
    -- silently become 'marked absent'."
    camera_id    INT UNSIGNED DEFAULT NULL,
    source       ENUM('camera','manual') NOT NULL DEFAULT 'camera',
    -- Who clicked "mark present" -- only set when source='manual'. Nullable/
    -- SET NULL on delete, same as unknown_detections.reviewed_by: this is an
    -- attribution field, not something that should ever block or cascade-
    -- delete an audit row if the teacher account is later removed.
    marked_by    INT UNSIGNED DEFAULT NULL,
    entry_type   ENUM('entry','re-entry') NOT NULL DEFAULT 'entry',
    ppe_status   ENUM('COMPLIANT','NON_COMPLIANT','UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    violations   JSON         DEFAULT NULL,   -- e.g. ["eyeshield_improper"]
    thumbnail_url VARCHAR(500) DEFAULT NULL,  -- Supabase frame URL, kept for existing readers (== face_crop_url)
    -- SAFEWATCH_MODEL_TRAINING.md C1b: tight identity crop + wider full-
    -- context crop, both from the tracklet's best-scoring frame. NULL for a
    -- manual mark (source='manual' above -- nothing was ever captured) and
    -- for rows written before this column existed.
    face_crop_url   VARCHAR(500) DEFAULT NULL,
    person_crop_url VARCHAR(500) DEFAULT NULL,
    detected_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id)  REFERENCES students(id)   ON DELETE CASCADE,
    FOREIGN KEY (schedule_id) REFERENCES schedules(id)  ON DELETE CASCADE,
    -- RESTRICT, not CASCADE: this table IS the compliance audit trail. Deleting
    -- a camera must not silently erase its attendance history — block the
    -- delete instead (admin UI should disable a camera, e.g. PUT
    -- /api/cameras/:id/status, rather than hard-delete one with history).
    -- A manual row (camera_id IS NULL) has nothing to restrict against.
    CONSTRAINT fk_attendance_camera
        FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE RESTRICT,
    FOREIGN KEY (marked_by) REFERENCES teachers(id) ON DELETE SET NULL,
    INDEX idx_schedule  (schedule_id),
    INDEX idx_student   (student_id),
    INDEX idx_detected  (detected_at),
    -- Covers AIserver's get_last_attendance_gap_seconds (app/db.py) --
    -- WHERE student_id = ? AND schedule_id = ? -- the hottest read path in
    -- the system, run on every known-face detection. The single-column
    -- idx_student/idx_schedule above still work but require scanning a
    -- student's full attendance history across every schedule to find just
    -- this one; MySQL's optimizer won't pick either at today's tiny test
    -- data volume (a full table scan wins on a handful of rows), confirmed
    -- correct at that scale via EXPLAIN, but this stops being true well
    -- before a school year's worth of attendance rows accumulates
    -- (SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.1, "N+1 or unindexed query
    -- patterns as data volume grows").
    INDEX idx_student_schedule (student_id, schedule_id)
);

-- ------------------------------------------------------------
-- unknown_detections
-- Flagged when a face is not recognised.
-- Teacher names the person → student record created/linked → enrolled.
-- clip_url: Supabase Storage (short video or frame sequence).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unknown_detections (
    id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    camera_id    INT UNSIGNED NOT NULL,
    schedule_id  INT UNSIGNED DEFAULT NULL,
    clip_url     VARCHAR(500) NOT NULL,   -- Supabase Storage URL
    embedding    JSON         NOT NULL,   -- float[512] so enrollment is instant
    samples      JSON         DEFAULT NULL,  -- D-23: best K sightings {score, embedding, crops}; never sent to browsers
    status       ENUM('pending','enrolled','dismissed','instructor') NOT NULL DEFAULT 'pending',  -- instructor: R-22
    student_id   INT UNSIGNED DEFAULT NULL,  -- filled after teacher names them
    reviewed_by  INT UNSIGNED DEFAULT NULL,  -- teacher who named them
    reviewed_by_admin INT UNSIGNED DEFAULT NULL,  -- D-24: an admin's review (reviewed_by is a teachers FK)
    reviewed_at  DATETIME     DEFAULT NULL,
    detected_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- SAFEWATCH_MODEL_TRAINING.md C1a: "possible match, needs confirmation"
    -- confidence tier -- distance fell in the looser POSSIBLE_MATCH_THRESHOLD
    -- band, not the confident-match one, so it stays a pending unknown
    -- rather than being auto-attributed, but with a name already suggested
    -- for a one-click confirm instead of the teacher typing it from scratch.
    possible_match_student_id INT UNSIGNED DEFAULT NULL,
    possible_match_distance   FLOAT        DEFAULT NULL,
    -- SAFEWATCH_MODEL_TRAINING.md C1b: same two-crop treatment as
    -- attendance_logs above (face_crop_url == clip_url's value, kept for
    -- existing readers; person_crop_url is new).
    face_crop_url   VARCHAR(500) DEFAULT NULL,
    person_crop_url VARCHAR(500) DEFAULT NULL,
    -- Same reasoning as attendance_logs.fk_attendance_camera above — this is
    -- the record of who was flagged and when, not disposable.
    CONSTRAINT fk_unknown_camera
        FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE RESTRICT,
    FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL,
    FOREIGN KEY (student_id)  REFERENCES students(id)  ON DELETE SET NULL,
    FOREIGN KEY (reviewed_by) REFERENCES teachers(id)  ON DELETE SET NULL,
    CONSTRAINT fk_unknown_admin FOREIGN KEY (reviewed_by_admin) REFERENCES admin_users(id) ON DELETE SET NULL,
    FOREIGN KEY (possible_match_student_id) REFERENCES students(id) ON DELETE SET NULL,
    INDEX idx_status    (status),
    INDEX idx_detected  (detected_at)
);

-- ------------------------------------------------------------
-- unsupervised_alerts
-- Policy decision (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.8): a NON_COMPLIANT
-- frame with no active schedule (after hours, a scheduling gap) used to be
-- silently dropped — nothing persisted or surfaced it. For a PPE-safety
-- system, someone unsupervised and non-compliant is a *more* important
-- signal than one during a supervised session, not a less important one, so
-- it's recorded here rather than folded into attendance_logs (which is
-- schedule-scoped by design — this explicitly is not).
-- student_id is nullable: the person may be a recognised student caught
-- outside class hours, or nobody the system can identify at all.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unsupervised_alerts (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    camera_id     INT UNSIGNED NOT NULL,
    student_id    INT UNSIGNED DEFAULT NULL,
    ppe_status    ENUM('NON_COMPLIANT','UNKNOWN') NOT NULL,
    violations    JSON         DEFAULT NULL,
    thumbnail_url VARCHAR(500) DEFAULT NULL,
    detected_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_unsupervised_camera
        FOREIGN KEY (camera_id)  REFERENCES cameras(id)  ON DELETE RESTRICT,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
    INDEX idx_camera    (camera_id),
    INDEX idx_detected  (detected_at),
    -- Same reasoning as attendance_logs.idx_student_schedule above --
    -- covers get_last_unsupervised_alert_gap_seconds's WHERE camera_id = ?
    -- AND student_id = ?. This table has no scoping mechanism bounding its
    -- growth the way attendance_logs is bounded per schedule (that's the
    -- open storage-retention gap in §1.1a), so the case for this index only
    -- gets stronger over time, not weaker.
    INDEX idx_camera_student (camera_id, student_id)
);

-- ------------------------------------------------------------
-- R-20 (2026-11-09): teacher requests that need admin approval (delete a detection, dismiss
-- an unknown, add a subject). Existing DBs: migrations/2026-11-09_r20_admin_requests.sql
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_requests (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    type          ENUM('delete_attendance','dismiss_unknown','add_subject') NOT NULL,
    target_id     INT UNSIGNED DEFAULT NULL,
    payload       JSON         DEFAULT NULL,
    reason        VARCHAR(500) DEFAULT NULL,
    requested_by  INT UNSIGNED NOT NULL,
    status        ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    reviewed_by   INT UNSIGNED DEFAULT NULL,
    review_note   VARCHAR(500) DEFAULT NULL,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at   DATETIME     DEFAULT NULL,
    FOREIGN KEY (requested_by) REFERENCES teachers(id) ON DELETE CASCADE,
    FOREIGN KEY (reviewed_by)  REFERENCES admin_users(id) ON DELETE SET NULL,
    INDEX idx_status (status),
    INDEX idx_target (type, target_id)
);

-- ------------------------------------------------------------
-- events (S3.0, R-14/R-15): one per walk-by; see migrations/2026-11-09_s30_events.sql
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- access_requests (S6.4 Request access, R-19 amended): see migrations/2026-11-09_s64_access_requests.sql
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS access_requests (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(150) NOT NULL,
    email          VARCHAR(255) NOT NULL,
    department_id  INT UNSIGNED DEFAULT NULL,
    password_hash  VARCHAR(255) DEFAULT NULL,           -- bcrypt; NULL once reviewed
    status         ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    teacher_id     INT UNSIGNED DEFAULT NULL,           -- the account created on approve
    reviewed_by    INT UNSIGNED DEFAULT NULL,           -- admin_users.id
    review_note    VARCHAR(500) DEFAULT NULL,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at    DATETIME     DEFAULT NULL,
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
    FOREIGN KEY (teacher_id)    REFERENCES teachers(id)    ON DELETE SET NULL,
    FOREIGN KEY (reviewed_by)   REFERENCES admin_users(id) ON DELETE SET NULL,
    INDEX idx_status (status),
    INDEX idx_email (email)
);

-- ------------------------------------------------------------
-- processing_jobs (S3.0b, R-14): one per finished recording segment; see migrations/2026-11-10_s30b_processing_jobs.sql
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- worker_status (S3, spec §3.10, R-28): the offline worker's heartbeat + effective detection values;
-- see migrations/2026-11-10_s39_worker_status.sql. Times are the DB's NOW() (remote worker clocks never used).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS worker_status (
    worker_id      VARCHAR(64)  NOT NULL PRIMARY KEY,
    pid            INT          NULL,
    state          ENUM('starting','idle','processing','stopped') NOT NULL DEFAULT 'starting',
    current_job_id INT          NULL,
    engines        VARCHAR(32)  NOT NULL,
    config         JSON         NOT NULL,
    started_at     DATETIME     NOT NULL,
    heartbeat_at   DATETIME     NOT NULL
);

-- ------------------------------------------------------------
-- schedule_students (R-1 / D-6): the class roster per session, so "absent" means something;
-- see migrations/2026-11-13_r1_schedule_students.sql. Admin writes, the owning teacher reads.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schedule_students (
    schedule_id  INT UNSIGNED NOT NULL,
    student_id   INT UNSIGNED NOT NULL,
    added_by     INT UNSIGNED NULL,
    added_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (schedule_id, student_id),
    INDEX idx_ss_student (student_id),
    CONSTRAINT fk_ss_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(id)   ON DELETE CASCADE,
    CONSTRAINT fk_ss_student  FOREIGN KEY (student_id)  REFERENCES students(id)    ON DELETE CASCADE,
    CONSTRAINT fk_ss_admin    FOREIGN KEY (added_by)    REFERENCES admin_users(id) ON DELETE SET NULL
);

-- ------------------------------------------------------------
-- semesters (R-2 repeating schedules, 2026-11-26): see migrations/2026-11-26_r2_semesters.sql
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS semesters (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,
  start_date  DATE         NOT NULL,
  end_date    DATE         NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_semester_start (start_date),
  CONSTRAINT chk_semester_dates CHECK (end_date > start_date)
);
