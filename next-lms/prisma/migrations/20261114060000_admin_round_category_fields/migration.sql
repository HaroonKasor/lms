-- 4b/4c admin items (additive):
--   enrollments.status_reason        why an enrolment was approved/rejected/suspended
--   certificate_requests.decision_reason  why a certificate request was rejected
--   cohorts.qr_token_version         "สร้างใหม่" revokes older round QR links
--   categories.description / sort_order  category detail moved out of the
--     __map__/category-detail learning_assets rows (backfilled below).

-- AlterTable
ALTER TABLE `categories` ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `sort_order` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `certificate_requests` ADD COLUMN `decision_reason` VARCHAR(500) NULL;

-- AlterTable
ALTER TABLE `cohorts` ADD COLUMN `qr_token_version` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `enrollments` ADD COLUMN `status_reason` VARCHAR(500) NULL;

-- Backfill: the newest detail row per category becomes its description.
UPDATE `categories` c
JOIN (
    SELECT a.organization_id,
           CAST(SUBSTRING(a.storage_path, CHAR_LENGTH('__map__/category-detail/') + 1) AS UNSIGNED) AS category_id,
           JSON_UNQUOTE(JSON_EXTRACT(a.metadata_json, '$.detail')) AS detail
    FROM `learning_assets` a
    JOIN (
        SELECT organization_id, storage_path, MAX(id) AS id
        FROM `learning_assets`
        WHERE asset_type = 'document' AND storage_path LIKE '\_\_map\_\_/category-detail/%'
        GROUP BY organization_id, storage_path
    ) latest ON latest.id = a.id
) d ON d.category_id = c.id AND d.organization_id = c.organization_id
SET c.description = NULLIF(TRIM(d.detail), '')
WHERE c.description IS NULL;

-- Keep today's order (by id) as the starting sort order.
UPDATE `categories` SET `sort_order` = `id` WHERE `sort_order` = 0;

-- The detail now lives on the category; drop the map rows.
DELETE FROM `learning_assets`
WHERE asset_type = 'document' AND storage_path LIKE '\_\_map\_\_/category-detail/%';
