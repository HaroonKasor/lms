ALTER TABLE `course_reviews` ADD COLUMN `updated_at` DATETIME(0) NULL;
UPDATE `course_reviews` SET `updated_at` = `created_at` WHERE `updated_at` IS NULL;
ALTER TABLE `course_reviews` MODIFY `updated_at` DATETIME(0) NOT NULL;

