-- Question bank (phase 4): additive tables and quiz settings. docs/specs/phase4-question-bank.md

-- AlterTable
ALTER TABLE `quiz_attempts` ADD COLUMN `expires_at` DATETIME(0) NULL;

-- AlterTable
ALTER TABLE `quizzes` ADD COLUMN `review_mode` ENUM('none', 'score', 'answers') NOT NULL DEFAULT 'score',
    ADD COLUMN `shuffle_options` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `shuffle_questions` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `question_banks` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('active', 'archived') NOT NULL DEFAULT 'active',
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `idx_question_banks_org_status`(`organization_id`, `status`),
    INDEX `idx_question_banks_created_by`(`created_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `question_bank_categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `bank_id` BIGINT UNSIGNED NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `uq_question_bank_categories_bank_name`(`bank_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `bank_id` BIGINT UNSIGNED NOT NULL,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching') NOT NULL,
    `difficulty` ENUM('easy', 'medium', 'hard') NOT NULL DEFAULT 'medium',
    `stem` TEXT NOT NULL,
    `media_url` VARCHAR(500) NULL,
    `options` JSON NULL,
    `answer_key` JSON NOT NULL,
    `explanation` TEXT NULL,
    `points` DECIMAL(6, 2) NOT NULL DEFAULT 1.00,
    `tags` JSON NULL,
    `exclusion_group` VARCHAR(64) NULL,
    `status` ENUM('active', 'archived') NOT NULL DEFAULT 'active',
    `version` INTEGER NOT NULL DEFAULT 1,
    `usage_count` INTEGER NOT NULL DEFAULT 0,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `updated_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `idx_bank_questions_draw`(`bank_id`, `category_id`, `difficulty`, `status`),
    INDEX `idx_bank_questions_category`(`category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_draw_rules` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quiz_id` BIGINT UNSIGNED NOT NULL,
    `bank_id` BIGINT UNSIGNED NOT NULL,
    `category_id` BIGINT UNSIGNED NULL,
    `difficulty` ENUM('easy', 'medium', 'hard') NULL,
    `count` INTEGER NOT NULL,
    `order_no` INTEGER NOT NULL DEFAULT 1,

    INDEX `idx_quiz_draw_rules_quiz`(`quiz_id`),
    INDEX `idx_quiz_draw_rules_bank`(`bank_id`),
    INDEX `idx_quiz_draw_rules_category`(`category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_fixed_questions` (
    `quiz_id` BIGINT UNSIGNED NOT NULL,
    `bank_question_id` BIGINT UNSIGNED NOT NULL,
    `order_no` INTEGER NOT NULL DEFAULT 1,

    INDEX `idx_quiz_fixed_questions_question`(`bank_question_id`),
    PRIMARY KEY (`quiz_id`, `bank_question_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_attempt_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `attempt_id` BIGINT UNSIGNED NOT NULL,
    `seq` INTEGER NOT NULL,
    `bank_question_id` BIGINT UNSIGNED NULL,
    `legacy_question_id` BIGINT UNSIGNED NULL,
    `question_version` INTEGER NOT NULL DEFAULT 1,
    `type` ENUM('single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'matching') NOT NULL,
    `stem` TEXT NOT NULL,
    `media_url` VARCHAR(500) NULL,
    `options` JSON NULL,
    `answer_key` JSON NOT NULL,
    `explanation` TEXT NULL,
    `points` DECIMAL(6, 2) NOT NULL DEFAULT 1.00,
    `response` JSON NULL,
    `is_correct` BOOLEAN NULL,
    `points_awarded` DECIMAL(6, 2) NULL,
    `answered_at` DATETIME(0) NULL,

    INDEX `idx_quiz_attempt_questions_bank_question`(`bank_question_id`),
    UNIQUE INDEX `uq_quiz_attempt_questions_seq`(`attempt_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `question_banks` ADD CONSTRAINT `fk_question_banks_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `question_bank_categories` ADD CONSTRAINT `fk_question_bank_categories_bank` FOREIGN KEY (`bank_id`) REFERENCES `question_banks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bank_questions` ADD CONSTRAINT `fk_bank_questions_bank` FOREIGN KEY (`bank_id`) REFERENCES `question_banks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bank_questions` ADD CONSTRAINT `fk_bank_questions_category` FOREIGN KEY (`category_id`) REFERENCES `question_bank_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_draw_rules` ADD CONSTRAINT `fk_quiz_draw_rules_quiz` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_draw_rules` ADD CONSTRAINT `fk_quiz_draw_rules_bank` FOREIGN KEY (`bank_id`) REFERENCES `question_banks`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_draw_rules` ADD CONSTRAINT `fk_quiz_draw_rules_category` FOREIGN KEY (`category_id`) REFERENCES `question_bank_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_fixed_questions` ADD CONSTRAINT `fk_quiz_fixed_questions_quiz` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_fixed_questions` ADD CONSTRAINT `fk_quiz_fixed_questions_question` FOREIGN KEY (`bank_question_id`) REFERENCES `bank_questions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempt_questions` ADD CONSTRAINT `fk_quiz_attempt_questions_attempt` FOREIGN KEY (`attempt_id`) REFERENCES `quiz_attempts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempt_questions` ADD CONSTRAINT `fk_quiz_attempt_questions_bank_question` FOREIGN KEY (`bank_question_id`) REFERENCES `bank_questions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

