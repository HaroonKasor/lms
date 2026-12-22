
-- AlterTable
ALTER TABLE `courses` ADD COLUMN `media_course_id` BIGINT UNSIGNED NULL;
-- CreateTable
CREATE TABLE `media_categories` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `name` VARCHAR(60) NOT NULL,    `sort_order` INTEGER NOT NULL DEFAULT 0,    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),    `updated_at` DATETIME(0) NOT NULL,    UNIQUE INDEX `uq_media_categories_name`(`name`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `media_items` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `category_id` BIGINT UNSIGNED NULL,    `title` VARCHAR(120) NOT NULL,    `description` TEXT NULL,    `type` ENUM('YOUTUBE', 'MP4') NOT NULL,    `youtube_id` VARCHAR(11) NULL,    `file_path` VARCHAR(500) NULL,    `mime_type` VARCHAR(100) NULL,    `size_bytes` BIGINT UNSIGNED NULL,    `duration_sec` INTEGER NULL,    `thumbnail_path` VARCHAR(500) NULL,    `tags` JSON NULL,    `active` BOOLEAN NOT NULL DEFAULT true,    `available_from` DATETIME(0) NULL,    `available_until` DATETIME(0) NULL,    `created_by` BIGINT UNSIGNED NOT NULL,    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),    `updated_at` DATETIME(0) NOT NULL,    INDEX `idx_media_items_category`(`category_id`),    INDEX `idx_media_items_created_by`(`created_by`),    INDEX `idx_media_items_active`(`active`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `transcripts` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `media_item_id` BIGINT UNSIGNED NOT NULL,    `source` ENUM('YOUTUBE', 'AI') NOT NULL,    `status` ENUM('QUEUED', 'PROCESSING', 'DONE', 'FAILED') NOT NULL DEFAULT 'QUEUED',    `attempts` INTEGER NOT NULL DEFAULT 0,    `last_error` TEXT NULL,    `segments` JSON NULL,    `language` VARCHAR(16) NOT NULL DEFAULT 'th',    `edited_by` BIGINT UNSIGNED NULL,    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),    `updated_at` DATETIME(0) NOT NULL,    UNIQUE INDEX `uq_transcripts_media_item`(`media_item_id`),    INDEX `idx_transcripts_status`(`status`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `media_courses` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `category_id` BIGINT UNSIGNED NULL,    `title` VARCHAR(120) NOT NULL,    `description` TEXT NULL,    `cover_path` VARCHAR(500) NULL,    `is_public` BOOLEAN NOT NULL DEFAULT false,    `learning_start` DATETIME(0) NULL,    `learning_end` DATETIME(0) NULL,    `seek_policy` ENUM('FREE', 'NO_SKIP_UNWATCHED') NOT NULL DEFAULT 'FREE',    `completion_mode` ENUM('ALL_ITEMS', 'PERCENT') NOT NULL DEFAULT 'ALL_ITEMS',    `completion_percent` INTEGER NULL,    `created_by` BIGINT UNSIGNED NOT NULL,    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),    `updated_at` DATETIME(0) NOT NULL,    INDEX `idx_media_courses_category`(`category_id`),    INDEX `idx_media_courses_created_by`(`created_by`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `media_course_items` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `media_course_id` BIGINT UNSIGNED NOT NULL,    `media_item_id` BIGINT UNSIGNED NOT NULL,    `sort_order` INTEGER NOT NULL DEFAULT 0,    INDEX `idx_media_course_items_order`(`media_course_id`, `sort_order`),    UNIQUE INDEX `uq_media_course_item`(`media_course_id`, `media_item_id`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateTable
CREATE TABLE `media_progress` (    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,    `user_id` BIGINT UNSIGNED NOT NULL,    `media_course_id` BIGINT UNSIGNED NOT NULL,    `media_item_id` BIGINT UNSIGNED NOT NULL,    `watched_seconds` INTEGER NOT NULL DEFAULT 0,    `max_position_sec` INTEGER NOT NULL DEFAULT 0,    `completed` BOOLEAN NOT NULL DEFAULT false,    `updated_at` DATETIME(0) NOT NULL,    INDEX `idx_media_progress_course`(`media_course_id`),    UNIQUE INDEX `uq_media_progress_user_course_item`(`user_id`, `media_course_id`, `media_item_id`),    PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CreateIndex
CREATE UNIQUE INDEX `uq_courses_media_course` ON `courses`(`media_course_id`);
-- CreateIndex
CREATE INDEX `idx_courses_media_course` ON `courses`(`media_course_id`);
-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_media_course` FOREIGN KEY (`media_course_id`) REFERENCES `media_courses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_items` ADD CONSTRAINT `fk_media_items_category` FOREIGN KEY (`category_id`) REFERENCES `media_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_items` ADD CONSTRAINT `fk_media_items_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `transcripts` ADD CONSTRAINT `fk_transcripts_media_item` FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `transcripts` ADD CONSTRAINT `fk_transcripts_edited_by` FOREIGN KEY (`edited_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_courses` ADD CONSTRAINT `fk_media_courses_category` FOREIGN KEY (`category_id`) REFERENCES `media_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_courses` ADD CONSTRAINT `fk_media_courses_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_course_items` ADD CONSTRAINT `fk_media_course_items_course` FOREIGN KEY (`media_course_id`) REFERENCES `media_courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_course_items` ADD CONSTRAINT `fk_media_course_items_item` FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_progress` ADD CONSTRAINT `fk_media_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_progress` ADD CONSTRAINT `fk_media_progress_course` FOREIGN KEY (`media_course_id`) REFERENCES `media_courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `media_progress` ADD CONSTRAINT `fk_media_progress_item` FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;