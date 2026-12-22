ALTER TABLE `users`
    ADD COLUMN `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    ADD COLUMN `must_change_password` BOOLEAN NOT NULL DEFAULT false,
    MODIFY COLUMN `status` ENUM('active', 'inactive', 'suspended', 'pending', 'closed') NOT NULL DEFAULT 'active';

CREATE TABLE `login_events` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `occurred_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `ip_hash` CHAR(64) NULL,
    `user_agent` VARCHAR(500) NULL,
    `provider` VARCHAR(32) NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_login_events_user_occurred` (`user_id`, `occurred_at`),
    CONSTRAINT `fk_login_events_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
