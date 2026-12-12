-- Preserve unknown historical dates; only new registrations get a timestamp.
ALTER TABLE `hairdresser`
  ADD COLUMN `registered_at` TIMESTAMP NULL DEFAULT NULL;

ALTER TABLE `hairdresser`
  MODIFY COLUMN `registered_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP;
