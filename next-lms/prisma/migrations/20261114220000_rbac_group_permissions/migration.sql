-- RBAC phase 1b (docs/specs/rbac.md section 2.2): module grants carried by groups
-- (departments), the matrix editor's optimistic version, and the per-organisation
-- cache version. Additive only; no existing table or column changes.

-- CreateTable
CREATE TABLE `group_permissions` (
    `department_id` BIGINT UNSIGNED NOT NULL,
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `module` VARCHAR(64) NOT NULL,
    `level` ENUM('off', 'view', 'manage_own', 'manage_all') NOT NULL,
    `updated_by_id` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `idx_group_permissions_org_module`(`organization_id`, `module`),
    PRIMARY KEY (`department_id`, `module`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `group_permission_versions` (
    `department_id` BIGINT UNSIGNED NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `updated_by_id` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`department_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rbac_versions` (
    `organization_id` BIGINT UNSIGNED NOT NULL,
    `version` BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `group_permissions` ADD CONSTRAINT `fk_group_permissions_department` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_permission_versions` ADD CONSTRAINT `fk_group_permission_versions_department` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rbac_versions` ADD CONSTRAINT `fk_rbac_versions_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

