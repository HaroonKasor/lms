ALTER TABLE `certificate_templates`
  ADD COLUMN `heading_text` VARCHAR(200) NULL,
  ADD COLUMN `show_hours` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `number_format` VARCHAR(120) NOT NULL DEFAULT '{number}';
