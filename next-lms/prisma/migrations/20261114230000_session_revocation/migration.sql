-- P7-BUG-001 / security review M2: logout revokes this session on the server.
-- Additive: a new table only. Rows expire with the token they revoke.

-- CreateTable
CREATE TABLE `revoked_sessions` (
    `sid` CHAR(32) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `expires_at` DATETIME(0) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_revoked_sessions_expires`(`expires_at`),
    INDEX `idx_revoked_sessions_user`(`user_id`),
    PRIMARY KEY (`sid`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
