-- R-1 (DECIDED 2026-11-09) / D-6: the class roster, so "absent" means something.
-- Schedules are one-off session rows (R-2 recurrence never built), so a roster is a per-SESSION snapshot: changing a
-- class list later never rewrites who was absent from an earlier session. A new session of the same class copies the
-- latest earlier session's list (APIserver routes/schedules.js); the admin editor can apply a list to later sessions.
-- Only named students go on a list (the API refuses 'Unknown' placeholders). Admin writes; the owning teacher reads.
-- Dev DB first; production = its own yes (deploy/server-pc/prod-migrate.ps1 -Only r1).

CREATE TABLE IF NOT EXISTS schedule_students (
  schedule_id  INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NOT NULL,
  added_by     INT UNSIGNED NULL,                                -- admin_users.id (NULL when copied from a session)
  added_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (schedule_id, student_id),
  INDEX idx_ss_student (student_id),
  CONSTRAINT fk_ss_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(id)   ON DELETE CASCADE,
  CONSTRAINT fk_ss_student  FOREIGN KEY (student_id)  REFERENCES students(id)    ON DELETE CASCADE,
  CONSTRAINT fk_ss_admin    FOREIGN KEY (added_by)    REFERENCES admin_users(id) ON DELETE SET NULL
);

-- Undo:
-- DROP TABLE schedule_students;
