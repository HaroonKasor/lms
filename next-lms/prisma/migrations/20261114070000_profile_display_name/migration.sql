-- Learner-chosen display name (item 13): empty keeps "first + last name".
-- AlterTable
ALTER TABLE `user_profiles` ADD COLUMN `display_name` VARCHAR(100) NULL;

