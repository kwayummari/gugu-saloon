-- Existing workers remain hairdressers until explicitly reclassified in admin.
ALTER TABLE hairdresser ADD COLUMN worker_role ENUM('hairdresser','washer','mchambuzi') NOT NULL DEFAULT 'hairdresser';
