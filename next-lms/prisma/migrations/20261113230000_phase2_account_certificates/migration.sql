ALTER TABLE `certificates` ADD COLUMN `revoked_reason` VARCHAR(80) NULL,
    ADD COLUMN `template_version` INTEGER NULL;

ALTER TABLE `courses` ADD COLUMN `certificate_template_id` BIGINT UNSIGNED NULL;

ALTER TABLE `user_profiles` ADD COLUMN `organization` VARCHAR(120) NULL,
    ADD COLUMN `position` VARCHAR(120) NULL;

ALTER TABLE `users` ADD COLUMN `deleted_by` BIGINT UNSIGNED NULL,
    ADD COLUMN `purged_at` DATETIME(0) NULL,
    ADD COLUMN `token_version` INTEGER NOT NULL DEFAULT 0;

CREATE TABLE `user_notification_preferences` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `course_reminders` BOOLEAN NOT NULL DEFAULT true,
    `certificate_issued` BOOLEAN NOT NULL DEFAULT true,
    `new_course_announcements` BOOLEAN NOT NULL DEFAULT true,
    `updated_at` DATETIME(0) NOT NULL,
    PRIMARY KEY (`user_id`),
    CONSTRAINT `fk_notification_preferences_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `certificate_templates` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `background_url` VARCHAR(500) NULL,
    `signature_url` VARCHAR(500) NULL,
    `signer_name` VARCHAR(120) NULL,
    `signer_title` VARCHAR(120) NULL,
    `fields` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    INDEX `certificate_templates_is_default_idx`(`is_default`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_certificate_template` FOREIGN KEY (`certificate_template_id`) REFERENCES `certificate_templates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
