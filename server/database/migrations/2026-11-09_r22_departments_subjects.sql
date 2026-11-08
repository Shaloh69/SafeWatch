-- R-22 (user, 2026-11-09): departments, subjects with EDP codes, shift, INSTRUCTOR outcome.
-- One-shot migration for an EXISTING database (fresh installs get the same from schema.sql).
-- Dev DB only until the user says yes for Aiven (P2). Undo: see the bottom of this file.
-- Shift (Morning/Afternoon) is derived from schedules.start_time (< 12:00 = Morning); no column.

CREATE TABLE IF NOT EXISTS departments (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(150) NOT NULL UNIQUE,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS subjects (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    department_id  INT UNSIGNED NOT NULL,
    code           VARCHAR(30)  NOT NULL,          -- course code, e.g. METVET (Figma)
    title          VARCHAR(150) NOT NULL,
    edp_code       VARCHAR(20)  NOT NULL UNIQUE,   -- registrar's EDP code, e.g. 69696969 (Figma)
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT,
    INDEX idx_department (department_id)
);

ALTER TABLE schedules
    ADD COLUMN subject_id INT UNSIGNED DEFAULT NULL AFTER teacher_id,
    ADD CONSTRAINT fk_schedule_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL;

-- INSTRUCTOR outcome: a teacher marks an Unknown as an instructor walking past (Figma
-- "Database IF NOT STUDENT": MY STUDENT / NOT MY STUDENT / INSTRUCTOR).
ALTER TABLE unknown_detections
    MODIFY COLUMN status ENUM('pending','enrolled','dismissed','instructor') NOT NULL DEFAULT 'pending';

INSERT IGNORE INTO departments (name) VALUES
    ('Mechanical Engineering'), ('Marine Engineering'), ('Industrial Engineering');

-- UNDO:
--   ALTER TABLE unknown_detections MODIFY COLUMN status ENUM('pending','enrolled','dismissed') NOT NULL DEFAULT 'pending';
--   ALTER TABLE schedules DROP FOREIGN KEY fk_schedule_subject, DROP COLUMN subject_id;
--   DROP TABLE subjects; DROP TABLE departments;
