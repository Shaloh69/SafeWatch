-- R-20 (user, 2026-11-09): teacher delete / dismiss-unknown / add-subject go to the admin as
-- requests. D-24: admin actions on unknowns were written into reviewed_by (a TEACHERS foreign key);
-- reviewed_by_admin records them instead. Dev DB only until a yes for Aiven (P2). Undo at the bottom.

CREATE TABLE IF NOT EXISTS admin_requests (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    type          ENUM('delete_attendance','dismiss_unknown','add_subject') NOT NULL,
    target_id     INT UNSIGNED DEFAULT NULL,      -- attendance_logs.id / unknown_detections.id
    payload       JSON         DEFAULT NULL,      -- add_subject: {department_id, code, title, edp_code}
    reason        VARCHAR(500) DEFAULT NULL,
    requested_by  INT UNSIGNED NOT NULL,          -- teachers.id
    status        ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    reviewed_by   INT UNSIGNED DEFAULT NULL,      -- admin_users.id
    review_note   VARCHAR(500) DEFAULT NULL,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at   DATETIME     DEFAULT NULL,
    FOREIGN KEY (requested_by) REFERENCES teachers(id) ON DELETE CASCADE,
    FOREIGN KEY (reviewed_by)  REFERENCES admin_users(id) ON DELETE SET NULL,
    INDEX idx_status (status),
    INDEX idx_target (type, target_id)
);

ALTER TABLE unknown_detections
    ADD COLUMN reviewed_by_admin INT UNSIGNED DEFAULT NULL AFTER reviewed_by,
    ADD CONSTRAINT fk_unknown_admin FOREIGN KEY (reviewed_by_admin) REFERENCES admin_users(id) ON DELETE SET NULL;

-- UNDO:
--   ALTER TABLE unknown_detections DROP FOREIGN KEY fk_unknown_admin, DROP COLUMN reviewed_by_admin;
--   DROP TABLE admin_requests;
