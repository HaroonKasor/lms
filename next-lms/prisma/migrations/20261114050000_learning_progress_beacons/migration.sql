-- Server-credited progress for legacy section courses (QA round 2 F1 follow-up).
-- Additive: credited watch seconds, tracked position/duration and the last
-- beacon time used to bound each credit by the server clock.
-- AlterTable
ALTER TABLE `learning_progress` ADD COLUMN `last_beacon_at` DATETIME(3) NULL,
    ADD COLUMN `tracked_duration_sec` DOUBLE NULL,
    ADD COLUMN `tracked_position_sec` DOUBLE NOT NULL DEFAULT 0,
    ADD COLUMN `watched_seconds` DOUBLE NOT NULL DEFAULT 0;

