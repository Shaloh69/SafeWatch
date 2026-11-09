-- S6.4 Request access (R-19 amended, user, 2026-11-09): a would-be instructor submits name, email,
-- department and a password on a public page; the admin approves or rejects it in the approval
-- queue (R-20 UI). The teachers row is created only on approve, from the stored bcrypt hash; the
-- hash is cleared on approve AND reject so no pending credential lingers.
-- Separate from admin_requests because the requester is not a teacher yet (requested_by there is
-- a NOT NULL teachers FK).
-- Dev DB only. The production MySQL on the server PC (R-25) needs its own yes (P2). Undo at the bottom.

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

-- UNDO:
--   DROP TABLE access_requests;
