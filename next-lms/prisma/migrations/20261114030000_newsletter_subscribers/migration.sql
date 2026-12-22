-- Newsletter subscribers become migration-managed (QA round 2 F6).
-- The table used to be created at runtime by src/lib/server/newsletter.js, so
-- existing databases (including the local QA one) may already have it with
-- exactly this shape. IF NOT EXISTS keeps those rows; fresh databases get the
-- table here. The runtime DDL has been removed.
CREATE TABLE IF NOT EXISTS `newsletter_subscribers` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(320) NOT NULL,
    `status` ENUM('active', 'unsubscribed') NOT NULL DEFAULT 'active',
    `source` VARCHAR(64) NULL,
    `requested_ip` VARCHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,
    `subscribed_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `unsubscribed_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `uq_newsletter_email`(`email`),
    INDEX `idx_newsletter_status`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
