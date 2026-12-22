-- cookie_consent_logs becomes migration-managed (QA round 2 F6 follow-up).
-- It was only ever created at runtime by src/lib/server/cookie-consent.js, so
-- no earlier migration creates it; existing databases already have it.
-- IF NOT EXISTS keeps their rows; fresh databases get it here.
CREATE TABLE IF NOT EXISTS `cookie_consent_logs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `consent_id` VARCHAR(64) NULL,
    `user_id` BIGINT UNSIGNED NULL,
    `choice` ENUM('all', 'essential', 'custom') NOT NULL DEFAULT 'essential',
    `categories_json` LONGTEXT NOT NULL,
    `consent_version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `policy_version` VARCHAR(64) NOT NULL,
    `source` VARCHAR(32) NULL,
    `requested_ip` VARCHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_cookie_consent_logs_user_id`(`user_id`),
    INDEX `idx_cookie_consent_logs_consent_id`(`consent_id`),
    INDEX `idx_cookie_consent_logs_created_at`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
