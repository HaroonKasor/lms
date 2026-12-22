-- AlterTable
ALTER TABLE `sections` ADD COLUMN `book_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `lesson_package_id` BIGINT UNSIGNED NULL;

-- CreateTable
CREATE TABLE `books` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(255) NOT NULL,
    `author` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `category` VARCHAR(120) NULL,
    `cover_path` VARCHAR(500) NULL,
    `pdf_path` VARCHAR(500) NOT NULL,
    `page_count` INTEGER NOT NULL,
    `visibility` ENUM('public_learners', 'course_only', 'hidden') NOT NULL DEFAULT 'public_learners',
    `status` ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_books_shelf`(`status`, `visibility`, `deleted_at`),
    INDEX `idx_books_creator`(`created_by`, `deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `book_courses` (
    `book_id` BIGINT UNSIGNED NOT NULL,
    `course_id` BIGINT UNSIGNED NOT NULL,

    INDEX `idx_book_courses_course`(`course_id`),
    PRIMARY KEY (`book_id`, `course_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `book_progress` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `book_id` BIGINT UNSIGNED NOT NULL,
    `last_page` INTEGER NOT NULL DEFAULT 1,
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `idx_book_progress_book`(`book_id`),
    PRIMARY KEY (`user_id`, `book_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `book_bookmarks` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `book_id` BIGINT UNSIGNED NOT NULL,
    `page` INTEGER NOT NULL,
    `note` VARCHAR(200) NULL,

    INDEX `idx_book_bookmarks_book`(`book_id`),
    PRIMARY KEY (`user_id`, `book_id`, `page`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lesson_packages` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `course_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `status` ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    INDEX `idx_lesson_packages_course`(`course_id`, `status`, `deleted_at`),
    INDEX `idx_lesson_packages_creator`(`created_by`, `deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lesson_pages` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `package_id` BIGINT UNSIGNED NOT NULL,
    `order_no` INTEGER NOT NULL,
    `type` ENUM('content', 'quiz') NOT NULL DEFAULT 'content',
    `markdown` LONGTEXT NULL,
    `image_refs` JSON NULL,

    UNIQUE INDEX `uq_lesson_pages_package_order`(`package_id`, `order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lesson_quiz_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `page_id` BIGINT UNSIGNED NOT NULL,
    `order_no` INTEGER NOT NULL,
    `type` ENUM('single', 'multi', 'truefalse') NOT NULL,
    `question` TEXT NOT NULL,
    `options` JSON NOT NULL,
    `correct_answers` JSON NOT NULL,
    `feedback` TEXT NULL,

    UNIQUE INDEX `uq_lesson_quiz_questions_page_order`(`page_id`, `order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lesson_progress` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `package_id` BIGINT UNSIGNED NOT NULL,
    `current_page` INTEGER NOT NULL DEFAULT 1,
    `completed` BOOLEAN NOT NULL DEFAULT false,
    `quiz_answers` JSON NULL,
    `score` DECIMAL(5, 2) NULL,
    `updated_at` DATETIME(0) NOT NULL,

    PRIMARY KEY (`user_id`, `package_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_sections_lesson_package` ON `sections`(`lesson_package_id`);

-- CreateIndex
CREATE INDEX `idx_sections_book` ON `sections`(`book_id`);

-- AddForeignKey
ALTER TABLE `sections` ADD CONSTRAINT `fk_sections_lesson_package` FOREIGN KEY (`lesson_package_id`) REFERENCES `lesson_packages`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sections` ADD CONSTRAINT `fk_sections_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `books` ADD CONSTRAINT `fk_books_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_courses` ADD CONSTRAINT `fk_book_courses_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_courses` ADD CONSTRAINT `fk_book_courses_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_progress` ADD CONSTRAINT `fk_book_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_progress` ADD CONSTRAINT `fk_book_progress_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_bookmarks` ADD CONSTRAINT `fk_book_bookmarks_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `book_bookmarks` ADD CONSTRAINT `fk_book_bookmarks_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_packages` ADD CONSTRAINT `fk_lesson_packages_course` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_packages` ADD CONSTRAINT `fk_lesson_packages_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_pages` ADD CONSTRAINT `fk_lesson_pages_package` FOREIGN KEY (`package_id`) REFERENCES `lesson_packages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_quiz_questions` ADD CONSTRAINT `fk_lesson_quiz_questions_page` FOREIGN KEY (`page_id`) REFERENCES `lesson_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_progress` ADD CONSTRAINT `fk_lesson_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_progress` ADD CONSTRAINT `fk_lesson_progress_package` FOREIGN KEY (`package_id`) REFERENCES `lesson_packages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

