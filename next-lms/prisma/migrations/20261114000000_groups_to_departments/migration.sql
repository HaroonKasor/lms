CREATE TABLE `department_group_metadata` (
    `department_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `legacy_group_id` BIGINT UNSIGNED NOT NULL,
    `description` TEXT NOT NULL,
    `role_code` VARCHAR(64) NOT NULL DEFAULT 'LEARNER',
    `roles` JSON NULL,
    `is_system_default` BOOLEAN NOT NULL DEFAULT false,
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `uq_department_group_metadata_legacy_group`(`legacy_group_id`),
    INDEX `idx_department_group_metadata_org`(`organization_id`),
    PRIMARY KEY (`department_id`),
    CONSTRAINT `fk_department_group_metadata_department`
      FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`)
      ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
