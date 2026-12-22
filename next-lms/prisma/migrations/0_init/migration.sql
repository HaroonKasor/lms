-- CreateTable
CREATE TABLE `users` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `username` VARCHAR(100) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `status` ENUM('active', 'inactive', 'suspended', 'pending') NOT NULL DEFAULT 'active',
    `last_login_at` DATETIME(0) NULL,
    `deleted_at` DATETIME(0) NULL,

    UNIQUE INDEX `uq_users_username`(`username`),
    UNIQUE INDEX `uq_users_email`(`email`),
    INDEX `idx_users_status`(`status`),
    INDEX `idx_users_deleted_at`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_profiles` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `first_name` VARCHAR(100) NULL,
    `last_name` VARCHAR(100) NULL,
    `phone` VARCHAR(20) NULL,
    `birthdate` DATE NULL,
    `avatar_url` VARCHAR(500) NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roles` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `display_name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_roles_org`(`organization_id`),
    UNIQUE INDEX `uq_roles_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_roles_org_code`(`organization_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_roles` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `role_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_user_roles_org`(`organization_id`),
    INDEX `idx_user_roles_org_user`(`organization_id`, `user_id`),
    INDEX `idx_user_roles_role_org`(`role_id`, `organization_id`),
    PRIMARY KEY (`user_id`, `role_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `parent_id` BIGINT UNSIGNED NULL,
    `code` VARCHAR(50) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,

    INDEX `idx_categories_parent`(`parent_id`),
    INDEX `idx_categories_parent_org`(`parent_id`, `organization_id`),
    UNIQUE INDEX `uq_categories_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_categories_org_code`(`organization_id`, `code`),
    UNIQUE INDEX `uq_categories_org_slug`(`organization_id`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tags` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_tags_org`(`organization_id`),
    UNIQUE INDEX `uq_tags_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_tags_org_slug`(`organization_id`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `courses` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `category_id` BIGINT UNSIGNED NULL,
    `cover_asset_id` BIGINT UNSIGNED NULL,
    `course_code` VARCHAR(100) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `title_en` VARCHAR(255) NULL,
    `level` ENUM('beginner', 'intermediate', 'advanced', 'all') NOT NULL DEFAULT 'all',
    `publish_status` ENUM('draft', 'review', 'published', 'archived') NOT NULL DEFAULT 'draft',
    `visibility` ENUM('private', 'organization', 'public') NOT NULL DEFAULT 'organization',
    `has_certificate` BOOLEAN NOT NULL DEFAULT false,
    `certificate_mode` ENUM('none', 'auto', 'manual') NOT NULL DEFAULT 'none',
    `max_enrollment` INTEGER NULL,
    `created_by` BIGINT UNSIGNED NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_courses_category`(`category_id`),
    INDEX `idx_courses_publish_status`(`publish_status`),
    INDEX `idx_courses_created_by`(`created_by`),
    INDEX `idx_courses_category_org`(`category_id`, `organization_id`),
    INDEX `idx_courses_cover_asset`(`cover_asset_id`),
    INDEX `idx_courses_cover_asset_org`(`cover_asset_id`, `organization_id`),
    INDEX `idx_courses_deleted_at`(`deleted_at`),
    INDEX `idx_courses_org`(`organization_id`),
    UNIQUE INDEX `uq_courses_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_courses_org_code`(`organization_id`, `course_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `course_instructors` (
    `course_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_course_instructors_course_org`(`course_id`, `organization_id`),
    INDEX `idx_course_instructors_org_user`(`organization_id`, `user_id`),
    INDEX `idx_course_instructors_user`(`user_id`),
    PRIMARY KEY (`course_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `course_tags` (
    `course_id` BIGINT UNSIGNED NOT NULL,
    `tag_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_course_tags_course_org`(`course_id`, `organization_id`),
    INDEX `idx_course_tags_tag`(`tag_id`),
    INDEX `idx_course_tags_tag_org`(`tag_id`, `organization_id`),
    PRIMARY KEY (`course_id`, `tag_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `course_prerequisites` (
    `course_id` BIGINT UNSIGNED NOT NULL,
    `prerequisite_course_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_course_prereq_course_org`(`course_id`, `organization_id`),
    INDEX `idx_course_prereq_prereq`(`prerequisite_course_id`),
    INDEX `idx_course_prereq_prereq_org`(`prerequisite_course_id`, `organization_id`),
    PRIMARY KEY (`course_id`, `prerequisite_course_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `learning_assets` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `asset_type` ENUM('video', 'audio', 'document', 'image', 'scorm', 'xapi', 'html', 'link', 'other') NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `storage_path` TEXT NULL,
    `public_url` TEXT NULL,
    `metadata_json` JSON NULL,
    `uploaded_by` BIGINT UNSIGNED NULL,
    `uploaded_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_learning_assets_type`(`asset_type`),
    INDEX `idx_learning_assets_uploaded_by`(`uploaded_by`),
    INDEX `idx_learning_assets_org`(`organization_id`),
    UNIQUE INDEX `uq_learning_assets_id_org`(`id`, `organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sections` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `asset_id` BIGINT UNSIGNED NULL,
    `title` VARCHAR(255) NOT NULL,
    `order_no` INTEGER NOT NULL DEFAULT 1,
    `section_type` ENUM('lesson', 'quiz', 'assignment', 'live', 'resource', 'other') NOT NULL DEFAULT 'lesson',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `is_public` BOOLEAN NOT NULL DEFAULT false,
    `max_learner` INTEGER NULL,

    INDEX `idx_sections_asset`(`asset_id`),
    UNIQUE INDEX `uq_sections_course_order`(`course_id`, `order_no`),
    UNIQUE INDEX `uq_sections_id_course`(`id`, `course_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `enrollments` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `cohort_id` BIGINT UNSIGNED NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('enrolled', 'in_progress', 'completed', 'dropped', 'cancelled') NOT NULL DEFAULT 'enrolled',
    `progress_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `enrolled_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `started_at` DATETIME(0) NULL,
    `completed_at` DATETIME(0) NULL,
    `last_activity_at` DATETIME(0) NULL,

    INDEX `idx_enrollments_status`(`status`),
    INDEX `idx_enrollments_course`(`course_id`),
    INDEX `idx_enrollments_user`(`user_id`),
    INDEX `idx_enrollments_cohort`(`cohort_id`),
    INDEX `idx_enrollments_cohort_course_org`(`cohort_id`, `course_id`, `organization_id`),
    INDEX `idx_enrollments_course_org`(`course_id`, `organization_id`),
    INDEX `idx_enrollments_org`(`organization_id`),
    INDEX `idx_enrollments_org_user`(`organization_id`, `user_id`),
    UNIQUE INDEX `uq_enrollments_id_course`(`id`, `course_id`),
    UNIQUE INDEX `uq_enrollments_id_course_user`(`id`, `course_id`, `user_id`),
    UNIQUE INDEX `uq_enrollments_user_course_org`(`user_id`, `course_id`, `organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `learning_progress` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `section_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('not_started', 'in_progress', 'completed', 'failed') NOT NULL DEFAULT 'not_started',
    `progress_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `score_raw` DECIMAL(10, 2) NULL,
    `score_scaled` DECIMAL(6, 4) NULL,
    `success` BOOLEAN NOT NULL DEFAULT false,
    `completion` BOOLEAN NOT NULL DEFAULT false,
    `current_time` DOUBLE NULL,
    `duration` DOUBLE NULL,

    INDEX `idx_learning_progress_enrollment_course`(`enrollment_id`, `course_id`),
    INDEX `idx_learning_progress_section`(`section_id`),
    INDEX `idx_learning_progress_section_course`(`section_id`, `course_id`),
    UNIQUE INDEX `uq_learning_progress_enrollment_section`(`enrollment_id`, `section_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quizzes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `section_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `passing_score` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `time_limit_min` INTEGER NULL,
    `status` ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',

    INDEX `idx_quizzes_course`(`course_id`),
    INDEX `idx_quizzes_section`(`section_id`),
    INDEX `idx_quizzes_section_course`(`section_id`, `course_id`),
    UNIQUE INDEX `uq_quizzes_id_course`(`id`, `course_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quiz_id` BIGINT UNSIGNED NOT NULL,
    `question_text` TEXT NOT NULL,
    `question_type` ENUM('single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay') NOT NULL,
    `choices_json` JSON NULL,
    `correct_answer_ids` JSON NULL,
    `order_no` INTEGER NOT NULL DEFAULT 1,

    INDEX `idx_quiz_questions_quiz`(`quiz_id`),
    INDEX `idx_quiz_questions_quiz_order`(`quiz_id`, `order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_attempts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quiz_id` BIGINT UNSIGNED NOT NULL,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `attempt_no` INTEGER NOT NULL DEFAULT 1,
    `score` DECIMAL(5, 2) NULL,
    `passed` BOOLEAN NOT NULL DEFAULT false,
    `answers_json` JSON NULL,
    `submitted_at` DATETIME(0) NULL,

    INDEX `idx_quiz_attempts_enrollment_course`(`enrollment_id`, `course_id`),
    INDEX `idx_quiz_attempts_quiz`(`quiz_id`),
    INDEX `idx_quiz_attempts_quiz_course`(`quiz_id`, `course_id`),
    UNIQUE INDEX `uq_quiz_attempts_enrollment_quiz_attempt`(`enrollment_id`, `quiz_id`, `attempt_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `certificates` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `verify_code` VARCHAR(64) NOT NULL,
    `certificate_url` TEXT NULL,
    `recipient_name` VARCHAR(255) NOT NULL,
    `issued_by` BIGINT UNSIGNED NULL,
    `issued_at` DATETIME(0) NULL,
    `status` ENUM('issued', 'revoked', 'expired') NOT NULL DEFAULT 'issued',

    UNIQUE INDEX `uq_certificates_enrollment`(`enrollment_id`),
    UNIQUE INDEX `uq_certificates_verify_code`(`verify_code`),
    INDEX `idx_certificates_issued_by`(`issued_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `xapi_registrations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `registration_uuid` VARCHAR(36) NOT NULL,
    `content_id` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `uq_xapi_registrations_enrollment`(`enrollment_id`),
    UNIQUE INDEX `uq_xapi_registrations_uuid`(`registration_uuid`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `xapi_statements` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `actor_id` BIGINT UNSIGNED NULL,
    `statement_id` VARCHAR(36) NOT NULL,
    `verb_id` VARCHAR(255) NOT NULL,
    `object_id` VARCHAR(500) NOT NULL,
    `statement_json` JSON NOT NULL,
    `received_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `uq_xapi_statements_statement_id`(`statement_id`),
    INDEX `idx_xapi_statements_actor`(`actor_id`),
    INDEX `idx_xapi_statements_enrollment`(`enrollment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cohorts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `start_at` DATETIME(0) NULL,
    `end_at` DATETIME(0) NULL,
    `status` ENUM('draft', 'open', 'closed', 'archived') NOT NULL DEFAULT 'draft',

    INDEX `idx_cohorts_course`(`course_id`),
    INDEX `idx_cohorts_course_org`(`course_id`, `organization_id`),
    INDEX `idx_cohorts_org`(`organization_id`),
    UNIQUE INDEX `uq_cohorts_id_course_org`(`id`, `course_id`, `organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `course_departments` (
    `course_id` BIGINT UNSIGNED NOT NULL,
    `department_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_course_departments_course_org`(`course_id`, `organization_id`),
    INDEX `idx_course_departments_department`(`department_id`),
    INDEX `idx_course_departments_dept_org`(`department_id`, `organization_id`),
    PRIMARY KEY (`course_id`, `department_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `course_reviews` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `enrollment_id` BIGINT UNSIGNED NOT NULL,
    `rating` INTEGER NOT NULL,
    `review_text` TEXT NULL,
    `is_public` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `uq_course_reviews_enrollment`(`enrollment_id`),
    INDEX `idx_course_reviews_course`(`course_id`),
    INDEX `idx_course_reviews_enrollment_course_user`(`enrollment_id`, `course_id`, `user_id`),
    INDEX `idx_course_reviews_user`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `department_users` (
    `department_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `joined_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_department_users_department_org`(`department_id`, `organization_id`),
    INDEX `idx_department_users_org_user`(`organization_id`, `user_id`),
    INDEX `idx_department_users_user`(`user_id`),
    PRIMARY KEY (`department_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `departments` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `parent_id` BIGINT UNSIGNED NULL,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `status` ENUM('active', 'inactive', 'archived') NOT NULL DEFAULT 'active',

    INDEX `idx_departments_org`(`organization_id`),
    INDEX `idx_departments_parent`(`parent_id`),
    INDEX `idx_departments_parent_org`(`parent_id`, `organization_id`),
    UNIQUE INDEX `uq_departments_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_departments_org_code`(`organization_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `learning_path_courses` (
    `learning_path_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `order_no` INTEGER NOT NULL DEFAULT 1,
    `is_required` BOOLEAN NOT NULL DEFAULT true,

    INDEX `idx_learning_path_courses_course`(`course_id`),
    INDEX `idx_learning_path_courses_course_org`(`course_id`, `organization_id`),
    INDEX `idx_learning_path_courses_path_org`(`learning_path_id`, `organization_id`),
    PRIMARY KEY (`learning_path_id`, `course_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `learning_paths` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `department_id` BIGINT UNSIGNED NULL,
    `code` VARCHAR(50) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_learning_paths_created_by`(`created_by`),
    INDEX `idx_learning_paths_department`(`department_id`),
    INDEX `idx_learning_paths_department_org`(`department_id`, `organization_id`),
    UNIQUE INDEX `uq_learning_paths_id_org`(`id`, `organization_id`),
    UNIQUE INDEX `uq_learning_paths_org_code`(`organization_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_recipients` (
    `notification_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `read_at` DATETIME(0) NULL,
    `delivered_at` DATETIME(0) NULL,

    INDEX `idx_notification_recipients_user`(`user_id`),
    PRIMARY KEY (`notification_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `type` VARCHAR(50) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `message` TEXT NOT NULL,
    `payload_json` JSON NULL,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_notifications_created_by`(`created_by`),
    INDEX `idx_notifications_org`(`organization_id`),
    INDEX `idx_notifications_type`(`type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization_users` (
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `employee_code` VARCHAR(50) NULL,
    `joined_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `status` ENUM('active', 'inactive', 'invited') NOT NULL DEFAULT 'active',

    INDEX `idx_org_users_user`(`user_id`),
    PRIMARY KEY (`organization_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organizations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `status` ENUM('active', 'inactive', 'archived') NOT NULL DEFAULT 'active',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `uq_organizations_code`(`code`),
    UNIQUE INDEX `uq_organizations_slug`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_learning_paths` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `learning_path_id` BIGINT UNSIGNED NOT NULL,
    `assigned_by` BIGINT UNSIGNED NULL,
    `status` ENUM('assigned', 'in_progress', 'completed', 'cancelled') NOT NULL DEFAULT 'assigned',
    `progress_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `assigned_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `completed_at` DATETIME(0) NULL,

    INDEX `idx_user_learning_paths_assigned_by`(`assigned_by`),
    INDEX `idx_user_learning_paths_path`(`learning_path_id`),
    UNIQUE INDEX `uq_user_learning_paths_user_path`(`user_id`, `learning_path_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_profiles` ADD CONSTRAINT `fk_user_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `roles` ADD CONSTRAINT `fk_roles_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_roles` ADD CONSTRAINT `fk_user_roles_org_user` FOREIGN KEY (`organization_id`, `user_id`) REFERENCES `organization_users`(`organization_id`, `user_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_roles` ADD CONSTRAINT `fk_user_roles_role_org` FOREIGN KEY (`role_id`, `organization_id`) REFERENCES `roles`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `fk_categories_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `fk_categories_parent` FOREIGN KEY (`parent_id`, `organization_id`) REFERENCES `categories`(`id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tags` ADD CONSTRAINT `fk_tags_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_category` FOREIGN KEY (`category_id`, `organization_id`) REFERENCES `categories`(`id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_cover_asset` FOREIGN KEY (`cover_asset_id`, `organization_id`) REFERENCES `learning_assets`(`id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `courses` ADD CONSTRAINT `fk_courses_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_instructors` ADD CONSTRAINT `fk_course_instructors_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_instructors` ADD CONSTRAINT `fk_course_instructors_org_user` FOREIGN KEY (`organization_id`, `user_id`) REFERENCES `organization_users`(`organization_id`, `user_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_tags` ADD CONSTRAINT `fk_course_tags_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_tags` ADD CONSTRAINT `fk_course_tags_tag` FOREIGN KEY (`tag_id`, `organization_id`) REFERENCES `tags`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_prerequisites` ADD CONSTRAINT `fk_course_prereq_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_prerequisites` ADD CONSTRAINT `fk_course_prereq_prerequisite` FOREIGN KEY (`prerequisite_course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_assets` ADD CONSTRAINT `fk_learning_assets_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_assets` ADD CONSTRAINT `fk_learning_assets_uploaded_by` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sections` ADD CONSTRAINT `fk_sections_asset` FOREIGN KEY (`asset_id`) REFERENCES `learning_assets`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sections` ADD CONSTRAINT `fk_sections_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `enrollments` ADD CONSTRAINT `fk_enrollments_cohort` FOREIGN KEY (`cohort_id`, `course_id`, `organization_id`) REFERENCES `cohorts`(`id`, `course_id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `enrollments` ADD CONSTRAINT `fk_enrollments_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `enrollments` ADD CONSTRAINT `fk_enrollments_org_user` FOREIGN KEY (`organization_id`, `user_id`) REFERENCES `organization_users`(`organization_id`, `user_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_progress` ADD CONSTRAINT `fk_learning_progress_enrollment` FOREIGN KEY (`enrollment_id`, `course_id`) REFERENCES `enrollments`(`id`, `course_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_progress` ADD CONSTRAINT `fk_learning_progress_section` FOREIGN KEY (`section_id`, `course_id`) REFERENCES `sections`(`id`, `course_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `fk_quizzes_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `fk_quizzes_section` FOREIGN KEY (`section_id`, `course_id`) REFERENCES `sections`(`id`, `course_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_questions` ADD CONSTRAINT `fk_quiz_questions_quiz` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempts` ADD CONSTRAINT `fk_quiz_attempts_enrollment` FOREIGN KEY (`enrollment_id`, `course_id`) REFERENCES `enrollments`(`id`, `course_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempts` ADD CONSTRAINT `fk_quiz_attempts_quiz` FOREIGN KEY (`quiz_id`, `course_id`) REFERENCES `quizzes`(`id`, `course_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `certificates` ADD CONSTRAINT `fk_certificates_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `certificates` ADD CONSTRAINT `fk_certificates_issued_by` FOREIGN KEY (`issued_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `xapi_registrations` ADD CONSTRAINT `fk_xapi_registrations_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `xapi_statements` ADD CONSTRAINT `fk_xapi_statements_actor` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `xapi_statements` ADD CONSTRAINT `fk_xapi_statements_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cohorts` ADD CONSTRAINT `fk_cohorts_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cohorts` ADD CONSTRAINT `fk_cohorts_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_departments` ADD CONSTRAINT `fk_course_departments_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_departments` ADD CONSTRAINT `fk_course_departments_department` FOREIGN KEY (`department_id`, `organization_id`) REFERENCES `departments`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `course_reviews` ADD CONSTRAINT `fk_course_reviews_enrollment` FOREIGN KEY (`enrollment_id`, `course_id`, `user_id`) REFERENCES `enrollments`(`id`, `course_id`, `user_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_users` ADD CONSTRAINT `fk_department_users_department` FOREIGN KEY (`department_id`, `organization_id`) REFERENCES `departments`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_users` ADD CONSTRAINT `fk_department_users_org_user` FOREIGN KEY (`organization_id`, `user_id`) REFERENCES `organization_users`(`organization_id`, `user_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `fk_departments_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `fk_departments_parent` FOREIGN KEY (`parent_id`, `organization_id`) REFERENCES `departments`(`id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_path_courses` ADD CONSTRAINT `fk_learning_path_courses_course` FOREIGN KEY (`course_id`, `organization_id`) REFERENCES `courses`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_path_courses` ADD CONSTRAINT `fk_learning_path_courses_path` FOREIGN KEY (`learning_path_id`, `organization_id`) REFERENCES `learning_paths`(`id`, `organization_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_paths` ADD CONSTRAINT `fk_learning_paths_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_paths` ADD CONSTRAINT `fk_learning_paths_department` FOREIGN KEY (`department_id`, `organization_id`) REFERENCES `departments`(`id`, `organization_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `learning_paths` ADD CONSTRAINT `fk_learning_paths_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_recipients` ADD CONSTRAINT `fk_notification_recipients_notification` FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_recipients` ADD CONSTRAINT `fk_notification_recipients_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `fk_notifications_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `fk_notifications_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `organization_users` ADD CONSTRAINT `fk_org_users_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `organization_users` ADD CONSTRAINT `fk_org_users_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_learning_paths` ADD CONSTRAINT `fk_user_learning_paths_assigned_by` FOREIGN KEY (`assigned_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_learning_paths` ADD CONSTRAINT `fk_user_learning_paths_path` FOREIGN KEY (`learning_path_id`) REFERENCES `learning_paths`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_learning_paths` ADD CONSTRAINT `fk_user_learning_paths_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
