-- Run after 014. Named indexes are guarded so a partially completed migration can be retried.
SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairdresser' AND INDEX_NAME='workers_branch_role_name');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `hairdresser` ADD INDEX `workers_branch_role_name` (companyId,branchId,worker_role,name)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairStyle' AND INDEX_NAME='services_branch_type');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `hairStyle` ADD INDEX `services_branch_type` (companyId,branchId,service_type)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='expenses' AND INDEX_NAME='expenses_branch_date');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `expenses` ADD INDEX `expenses_branch_date` (companyId,branchId,date)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shifts' AND INDEX_NAME='active_manager_shift');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `shifts` ADD INDEX `active_manager_shift` (branch_id,manager_id,status,start_time)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders' AND INDEX_NAME='legacy_branch_receipt');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `orders` ADD INDEX `legacy_branch_receipt` (companyId,branchId,receiptNumber)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairDressing' AND INDEX_NAME='worker_service_lookup');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `hairDressing` ADD INDEX `worker_service_lookup` (hairdresserId,hairStyleId)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairDressing' AND INDEX_NAME='service_worker_lookup');
SET @ddl = IF(@index_exists=0,'ALTER TABLE `hairDressing` ADD INDEX `service_worker_lookup` (hairStyleId,hairdresserId)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairdresser' AND INDEX_NAME='workers_branch_name');
SET @ddl = IF(@index_exists=0,'ALTER TABLE hairdresser ADD INDEX workers_branch_name (companyId,branchId,name,id)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;

SET @index_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hairdresser' AND INDEX_NAME='workers_branch_registered');
SET @ddl = IF(@index_exists=0,'ALTER TABLE hairdresser ADD INDEX workers_branch_registered (companyId,branchId,registered_at,id)','SELECT 1');
PREPARE index_statement FROM @ddl;
EXECUTE index_statement;
DEALLOCATE PREPARE index_statement;
