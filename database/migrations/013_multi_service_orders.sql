-- Multi-service receipts. Existing orders remain valid single-service records.
-- Run before deploying the API and clients that use these columns.
ALTER TABLE `hairStyle`
  ADD COLUMN `service_type` ENUM('hairdressing','washing','kuchambua') NOT NULL DEFAULT 'hairdressing';

CREATE TABLE `order_receipts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `company_id` INT NOT NULL,
  `branch_id` INT NOT NULL,
  `manager_id` INT NOT NULL,
  `shift_id` INT NOT NULL,
  `receipt_number` VARCHAR(40) NOT NULL,
  `request_key` VARCHAR(80) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `customer_name` VARCHAR(255) NOT NULL,
  `customer_phone` VARCHAR(30) NOT NULL,
  `business_date` DATE NOT NULL,
  `total_amount` DECIMAL(14,2) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `unique_receipt` (`company_id`,`branch_id`,`receipt_number`),
  UNIQUE KEY `unique_order_request` (`company_id`,`branch_id`,`request_key`),
  KEY `receipt_shift` (`shift_id`)
) ENGINE=InnoDB;

-- The existing orders table becomes the compatibility service-line table.
-- NULL order_id means an existing single-service order, counted separately.
ALTER TABLE `orders`
  ADD COLUMN `order_id` BIGINT NULL,
  ADD COLUMN `service_type` ENUM('hairdressing','washing','kuchambua') NULL,
  ADD COLUMN `service_name` VARCHAR(255) NULL,
  ADD COLUMN `worker_name` VARCHAR(255) NULL,
  ADD COLUMN `service_amount` DECIMAL(12,2) NULL,
  ADD COLUMN `worker_amount` DECIMAL(12,2) NULL,
  ADD COLUMN `office_amount` DECIMAL(12,2) NULL,
  ADD COLUMN `cost_of_hair` DECIMAL(12,2) NULL,
  ADD COLUMN `beads_amount` DECIMAL(12,2) NULL,
  ADD INDEX `order_receipt_lines` (`order_id`),
  ADD INDEX `payroll_service_type` (`companyId`,`branchId`,`date`,`service_type`);

-- New orders use immutable prices and service categories captured at purchase.
-- Existing lines retain their previous catalog-price behavior, and remain
-- hairdressing payroll even when a catalog entry is subsequently reclassified.
CREATE VIEW `order_service_prices` AS
SELECT o.id AS order_line_id,
  COALESCE(o.service_name, hs.name) AS name,
  hs.description,
  COALESCE(o.service_type, 'hairdressing') AS service_type,
  COALESCE(o.service_amount, hs.amount) AS amount,
  COALESCE(o.worker_amount, hs.hairDresserAmount) AS hairDresserAmount,
  COALESCE(o.office_amount, hs.officeAmount) AS officeAmount,
  COALESCE(o.cost_of_hair, hs.costOfHair) AS costOfHair,
  COALESCE(o.beads_amount, hs.vishanga) AS vishanga
FROM orders o
LEFT JOIN hairStyle hs ON hs.id = o.hairStyleId;
