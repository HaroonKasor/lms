-- Batch 2: password-capability marker, bookmark metadata, and enrolment paths.
-- Additive only; existing Google-linked accounts are deliberately treated as
-- provider-only until they explicitly set/reset a password.
ALTER TABLE users ADD COLUMN password_set_at DATETIME(0) NULL;

UPDATE users u
LEFT JOIN user_auth_identities iai ON iai.user_id = u.id AND iai.provider = 'google'
SET u.password_set_at = u.updated_at
WHERE iai.user_id IS NULL;

ALTER TABLE book_bookmarks ADD COLUMN created_at DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX idx_users_candidate_scan ON users(status, deleted_at, id);
CREATE INDEX idx_enrollments_course_user ON enrollments(course_id, user_id);
CREATE INDEX idx_enrollments_org_course_status ON enrollments(organization_id, course_id, status);
