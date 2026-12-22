-- Batch 3 backend gaps: bounded organisation enrolment work-table queries.
-- Additive indexes only; no existing data or columns are changed.
CREATE INDEX `idx_enrollments_org_enrolled_order` ON `enrollments`(`organization_id`, `enrolled_at`, `id`);
CREATE INDEX `idx_enrollments_org_round_enrolled_order` ON `enrollments`(`organization_id`, `cohort_id`, `enrolled_at`, `id`);
CREATE INDEX `idx_enrollments_org_course_status_enrolled_order` ON `enrollments`(`organization_id`, `course_id`, `status`, `enrolled_at`, `id`);
