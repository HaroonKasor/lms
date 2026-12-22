-- CreateTable
CREATE TABLE `learner_notes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `section_id` BIGINT UNSIGNED NULL,
    `media_item_id` BIGINT UNSIGNED NULL,
    `position_seconds` INTEGER NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_learner_notes_user_course_deleted`(`user_id`, `course_id`, `deleted_at`),
    INDEX `idx_learner_notes_user_updated`(`user_id`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `learner_notes` ADD CONSTRAINT `fk_learner_notes_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learner_notes` ADD CONSTRAINT `fk_learner_notes_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learner_notes` ADD CONSTRAINT `fk_learner_notes_section` FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learner_notes` ADD CONSTRAINT `fk_learner_notes_media_item` FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

