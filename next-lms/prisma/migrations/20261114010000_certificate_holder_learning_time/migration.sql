-- Certificate holder link (additive) and daily learning time.

-- AlterTable
ALTER TABLE `certificates` ADD COLUMN `user_id` BIGINT UNSIGNED NULL;

-- CreateTable
CREATE TABLE `learning_time_daily` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `day` DATE NOT NULL,
    `seconds` INTEGER NOT NULL DEFAULT 0,
    `last_credit_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`user_id`, `day`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_certificates_user_path` ON `certificates`(`user_id`, `learning_path_id`);

-- AddForeignKey
ALTER TABLE `certificates` ADD CONSTRAINT `fk_certificates_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_time_daily` ADD CONSTRAINT `fk_learning_time_daily_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1: every certificate with an enrollment belongs to that enrollment's learner
-- (course certificates, and path certificates the old issuer anchored to an enrollment).
UPDATE `certificates` c
JOIN `enrollments` e ON e.`id` = c.`enrollment_id`
SET c.`user_id` = e.`user_id`
WHERE c.`user_id` IS NULL;

-- Backfill 2: a path certificate without an enrollment is attributed only when exactly
-- one learner is assigned to that path. Anything ambiguous stays NULL (hidden from every
-- learner list, still visible to admins) rather than being guessed from the recipient name.
UPDATE `certificates` c
JOIN (
    SELECT `learning_path_id`, MIN(`user_id`) AS `only_user_id`
    FROM `user_learning_paths`
    GROUP BY `learning_path_id`
    HAVING COUNT(*) = 1
) p ON p.`learning_path_id` = c.`learning_path_id`
SET c.`user_id` = p.`only_user_id`
WHERE c.`user_id` IS NULL AND c.`enrollment_id` IS NULL AND c.`learning_path_id` IS NOT NULL;
