-- AlterTable
ALTER TABLE `courses` ADD COLUMN `questionnaire_id` BIGINT UNSIGNED NULL;

-- CreateTable
CREATE TABLE `questionnaires` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `required_for_certificate` BOOLEAN NOT NULL DEFAULT false,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_questionnaires_org_enabled`(`organization_id`, `enabled`),
    INDEX `idx_questionnaires_created_by`(`created_by`),
    INDEX `idx_questionnaires_deleted_at`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questionnaire_sections` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `questionnaire_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `order` INTEGER NOT NULL,

    INDEX `idx_questionnaire_sections_order`(`questionnaire_id`, `order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questionnaire_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `section_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('SCALE', 'CHOICE', 'TEXT') NOT NULL,
    `text` VARCHAR(500) NOT NULL,
    `required` BOOLEAN NOT NULL DEFAULT false,
    `order` INTEGER NOT NULL,
    `scale_min_label` VARCHAR(40) NULL,
    `scale_max_label` VARCHAR(40) NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_questionnaire_questions_order`(`section_id`, `order`),
    INDEX `idx_questionnaire_questions_deleted_at`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questionnaire_options` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `question_id` BIGINT UNSIGNED NOT NULL,
    `label` VARCHAR(200) NOT NULL,
    `order` INTEGER NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_questionnaire_options_order`(`question_id`, `order`),
    INDEX `idx_questionnaire_options_deleted_at`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questionnaire_responses` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `questionnaire_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `enrollment_id` BIGINT UNSIGNED NULL,
    `submitted_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_questionnaire_responses_submitted`(`questionnaire_id`, `submitted_at`),
    INDEX `idx_questionnaire_responses_course`(`course_id`),
    UNIQUE INDEX `uq_questionnaire_response_user_course`(`questionnaire_id`, `course_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questionnaire_answers` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `response_id` BIGINT UNSIGNED NOT NULL,
    `question_id` BIGINT UNSIGNED NOT NULL,
    `scale_value` INTEGER NULL,
    `option_id` BIGINT UNSIGNED NULL,
    `text_value` TEXT NULL,
    `question_text` VARCHAR(500) NOT NULL,
    `question_type` ENUM('SCALE', 'CHOICE', 'TEXT') NOT NULL,

    INDEX `idx_questionnaire_answers_question`(`question_id`),
    INDEX `idx_questionnaire_answers_option`(`option_id`),
    UNIQUE INDEX `uq_questionnaire_answer_question`(`response_id`, `question_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_questionnaire` FOREIGN KEY (`questionnaire_id`) REFERENCES `questionnaires`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaires` ADD CONSTRAINT `fk_questionnaires_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaires` ADD CONSTRAINT `fk_questionnaires_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_sections` ADD CONSTRAINT `fk_questionnaire_sections_questionnaire` FOREIGN KEY (`questionnaire_id`) REFERENCES `questionnaires`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_questions` ADD CONSTRAINT `fk_questionnaire_questions_section` FOREIGN KEY (`section_id`) REFERENCES `questionnaire_sections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_options` ADD CONSTRAINT `fk_questionnaire_options_question` FOREIGN KEY (`question_id`) REFERENCES `questionnaire_questions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_responses` ADD CONSTRAINT `fk_questionnaire_responses_questionnaire` FOREIGN KEY (`questionnaire_id`) REFERENCES `questionnaires`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_responses` ADD CONSTRAINT `fk_questionnaire_responses_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_responses` ADD CONSTRAINT `fk_questionnaire_responses_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_responses` ADD CONSTRAINT `fk_questionnaire_responses_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_answers` ADD CONSTRAINT `fk_questionnaire_answers_response` FOREIGN KEY (`response_id`) REFERENCES `questionnaire_responses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_answers` ADD CONSTRAINT `fk_questionnaire_answers_question` FOREIGN KEY (`question_id`) REFERENCES `questionnaire_questions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_answers` ADD CONSTRAINT `fk_questionnaire_answers_option` FOREIGN KEY (`option_id`) REFERENCES `questionnaire_options`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

