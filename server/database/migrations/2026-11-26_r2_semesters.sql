-- R-2 (RULED 2026-11-26, owner): repeating schedules. Schedules stay one-off session rows (each date can be edited or
-- cancelled alone; rosters keep their per-session copy rule), and a repeat creates one row per ticked weekday up to an
-- end date or "the end of the semester". The admin sets the semesters in Settings: two per school year,
-- 1st semester August-December and 2nd semester January-May (owner), exact dates editable.
-- Dev DB first; production = its own yes (deploy/server-pc/prod-migrate.ps1 -Only r2).

CREATE TABLE IF NOT EXISTS semesters (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,                       -- e.g. "1st Semester 2026-2027"
  start_date  DATE         NOT NULL,
  end_date    DATE         NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_semester_start (start_date),
  CONSTRAINT chk_semester_dates CHECK (end_date > start_date)
);

-- Undo:
-- DROP TABLE semesters;
