-- Phase 7: the course auto-approve / course settings / section settings values
-- move from __map__/... learning_assets rows into real columns. Additive: new
-- nullable columns, then a backfill from the newest map row per course/section
-- (the same row compat-db read: latest id wins). The map rows are kept for now.

-- AlterTable
ALTER TABLE `courses` ADD COLUMN `compat_auto_approve` BOOLEAN NULL,
    ADD COLUMN `compat_settings` JSON NULL;

-- AlterTable
ALTER TABLE `sections` ADD COLUMN `compat_settings` JSON NULL;

-- Backfill: course auto-approve (only a real JSON boolean counts, as before).
UPDATE `courses` c
JOIN `learning_assets` la ON la.id = (
    SELECT MAX(x.id) FROM `learning_assets` x
    WHERE x.asset_type = 'document' AND x.organization_id = c.organization_id
      AND x.storage_path = CONCAT('__map__/course-auto-approve/', c.id)
)
SET c.compat_auto_approve = IF(JSON_UNQUOTE(JSON_EXTRACT(la.metadata_json, '$.autoApprove')) = 'true', 1, 0)
WHERE JSON_TYPE(JSON_EXTRACT(la.metadata_json, '$.autoApprove')) = 'BOOLEAN';

-- Backfill: course settings (the map's bookkeeping keys dropped).
UPDATE `courses` c
JOIN `learning_assets` la ON la.id = (
    SELECT MAX(x.id) FROM `learning_assets` x
    WHERE x.asset_type = 'document' AND x.organization_id = c.organization_id
      AND x.storage_path = CONCAT('__map__/course-settings/', c.id)
)
SET c.compat_settings = JSON_REMOVE(la.metadata_json, '$.kind', '$.courseId')
WHERE JSON_TYPE(la.metadata_json) = 'OBJECT';

-- Backfill: section settings.
UPDATE `sections` s
JOIN `courses` c ON c.id = s.course_id
JOIN `learning_assets` la ON la.id = (
    SELECT MAX(x.id) FROM `learning_assets` x
    WHERE x.asset_type = 'document' AND x.organization_id = c.organization_id
      AND x.storage_path = CONCAT('__map__/section-settings/', s.id)
)
SET s.compat_settings = JSON_REMOVE(la.metadata_json, '$.kind', '$.sectionId')
WHERE JSON_TYPE(la.metadata_json) = 'OBJECT';
