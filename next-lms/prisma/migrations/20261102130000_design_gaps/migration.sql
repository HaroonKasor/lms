-- Additive redesign data-model gaps. Generated with:
-- npx prisma migrate diff --from-schema prisma/schema.pre-design-gaps.prisma --to-schema prisma/schema.prisma --script

-- AlterTable
ALTER TABLE `user_profiles` ADD COLUMN `bio` TEXT NULL,
    ADD COLUMN `expertise` JSON NULL,
    ADD COLUMN `headline` VARCHAR(120) NULL;

-- AlterTable
ALTER TABLE `courses` ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `estimated_minutes` INTEGER NULL,
    ADD COLUMN `language` VARCHAR(8) NOT NULL DEFAULT 'th',
    ADD COLUMN `learning_outcomes` JSON NULL,
    ADD COLUMN `outcome_line` VARCHAR(160) NULL,
    ADD COLUMN `requires_approval` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `sections` ADD COLUMN `is_preview` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: enum values are additive only.
ALTER TABLE `enrollments` MODIFY `status` ENUM('enrolled', 'in_progress', 'completed', 'dropped', 'cancelled', 'pending', 'rejected', 'suspended') NOT NULL DEFAULT 'enrolled';

-- AlterTable
ALTER TABLE `quizzes` ADD COLUMN `max_attempts` INTEGER NULL;

-- AlterTable
ALTER TABLE `quiz_attempts` ADD COLUMN `started_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    ADD COLUMN `timed_out` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `certificates` ADD COLUMN `learning_path_id` BIGINT UNSIGNED NULL,
    MODIFY `enrollment_id` BIGINT UNSIGNED NULL;

-- AlterTable
ALTER TABLE `cohorts` ADD COLUMN `max_learners` INTEGER NULL,
    ADD COLUMN `registration_end` DATETIME(0) NULL,
    ADD COLUMN `registration_start` DATETIME(0) NULL;

-- AlterTable
ALTER TABLE `learning_paths` ADD COLUMN `audience` VARCHAR(160) NULL,
    ADD COLUMN `cover_path` VARCHAR(500) NULL,
    ADD COLUMN `has_certificate` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `level` ENUM('beginner', 'intermediate', 'advanced', 'all') NOT NULL DEFAULT 'all',
    ADD COLUMN `outcome_line` VARCHAR(160) NULL;

-- CreateIndex
CREATE INDEX `idx_certificates_learning_path` ON `certificates`(`learning_path_id`);

-- AddForeignKey
ALTER TABLE `certificates` ADD CONSTRAINT `fk_certificates_learning_path` FOREIGN KEY (`learning_path_id`) REFERENCES `learning_paths`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
