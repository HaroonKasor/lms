-- Backend gaps batch 4: private upcoming-work lookup.
-- Additive only; this matches GET /api/me/upcoming's tenant/user/status/deadline predicate.
CREATE INDEX `idx_enrollments_org_user_status_due`
    ON `enrollments`(`organization_id`, `user_id`, `status`, `learning_end_at`);
