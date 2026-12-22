-- Phase 6 backend gaps (books + lesson packages). Additive only.
-- Books: original upload name (sanitised), stored PDF size, optional language.
ALTER TABLE `books`
  ADD COLUMN `pdf_size` BIGINT UNSIGNED NULL,
  ADD COLUMN `pdf_original_name` VARCHAR(255) NULL,
  ADD COLUMN `language` VARCHAR(5) NULL;

-- Lesson packages: learners read an immutable published snapshot; authors
-- edit the live tables (the draft) until they publish again.
ALTER TABLE `lesson_packages`
  ADD COLUMN `published_snapshot` JSON NULL,
  ADD COLUMN `published_at` DATETIME(0) NULL,
  ADD COLUMN `draft_dirty` BOOLEAN NOT NULL DEFAULT false;
