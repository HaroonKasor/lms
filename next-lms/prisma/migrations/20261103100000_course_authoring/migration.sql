-- AlterTable
ALTER TABLE `courses` ADD COLUMN `allow_certificate_print` BOOLEAN NULL,
    ADD COLUMN `authoring_approval` ENUM('auto', 'admin') NULL,
    ADD COLUMN `authoring_certificate` ENUM('issue', 'none') NULL,
    ADD COLUMN `authoring_status` ENUM('active', 'inactive') NULL,
    ADD COLUMN `authoring_type` ENUM('MEDIA', 'EXAM', 'CLASSROOM', 'TINCAN') NULL,
    ADD COLUMN `authoring_visibility` ENUM('public', 'hidden') NULL,
    ADD COLUMN `auto_approve_certificate` BOOLEAN NULL,
    ADD COLUMN `certificate_template_key` VARCHAR(100) NULL,
    ADD COLUMN `cover_image_path` VARCHAR(500) NULL,
    ADD COLUMN `exam_category_key` VARCHAR(100) NULL,
    ADD COLUMN `post_test_config` JSON NULL,
    ADD COLUMN `pre_test_config` JSON NULL,
    ADD COLUMN `questionnaire_survey_key` VARCHAR(100) NULL,
    ADD COLUMN `registration_config` JSON NULL;

-- AlterTable
ALTER TABLE `enrollments` ADD COLUMN `learning_end_at` DATETIME(0) NULL,
    ADD COLUMN `learning_start_at` DATETIME(0) NULL;

-- AlterTable
ALTER TABLE `cohorts` ADD COLUMN `allow_certificate_print` BOOLEAN NULL,
    ADD COLUMN `authoring_approval` ENUM('auto', 'admin') NULL,
    ADD COLUMN `authoring_certificate` ENUM('issue', 'none') NULL,
    ADD COLUMN `authoring_status` ENUM('active', 'inactive') NULL,
    ADD COLUMN `authoring_visibility` ENUM('public', 'hidden') NULL,
    ADD COLUMN `auto_approve_certificate` BOOLEAN NULL,
    ADD COLUMN `certificate_template_key` VARCHAR(100) NULL,
    ADD COLUMN `code` VARCHAR(100) NULL,
    ADD COLUMN `detail` TEXT NULL,
    ADD COLUMN `exam_config` JSON NULL,
    ADD COLUMN `group_ids` JSON NULL;

-- CreateTable
CREATE TABLE `certificate_requests` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `decided_at` DATETIME(0) NULL,
    `decided_by` BIGINT UNSIGNED NULL,

    UNIQUE INDEX `uq_certificate_requests_enrollment`(`enrollment_id`),
    INDEX `idx_certificate_requests_status_created`(`status`, `created_at`),
    INDEX `idx_certificate_requests_decided_by`(`decided_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `uq_cohorts_course_code` ON `cohorts`(`course_id`, `code`);

-- AddForeignKey
ALTER TABLE `certificate_requests` ADD CONSTRAINT `fk_certificate_requests_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `certificate_requests` ADD CONSTRAINT `fk_certificate_requests_decided_by` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

