ALTER TABLE orders ADD COLUMN service_status ENUM('completed','cancelled','refunded','deleted') NOT NULL DEFAULT 'completed';
CREATE TABLE payroll_days (
 company_id INT NOT NULL, branch_id INT NOT NULL, business_date DATE NOT NULL,
 status ENUM('open','approved','paid') NOT NULL DEFAULT 'open',
 PRIMARY KEY(company_id,branch_id,business_date)
) ENGINE=InnoDB;
CREATE TABLE payroll_audit (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 company_id INT NOT NULL, branch_id INT NOT NULL, business_date DATE NOT NULL,
 actor_id INT NOT NULL, action VARCHAR(30) NOT NULL, service_line_id BIGINT NULL,
 reason VARCHAR(500) NOT NULL, before_state JSON NULL, after_state JSON NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX payroll_audit_day(company_id,branch_id,business_date,id)
) ENGINE=InnoDB;
ALTER TABLE orders ADD CONSTRAINT payroll_receipt_fk FOREIGN KEY (order_id) REFERENCES order_receipts(id);

-- Retain source lines for historical traceability and protect finalized days
-- even when a legacy maintenance script writes directly to orders.
CREATE TRIGGER payroll_protect_service_update BEFORE UPDATE ON orders FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM payroll_days WHERE
    ((company_id=OLD.companyId AND branch_id=OLD.branchId AND business_date=DATE(OLD.date))
     OR (company_id=NEW.companyId AND branch_id=NEW.branchId AND business_date=DATE(NEW.date)))
    AND status IN ('approved','paid')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Payroll day is locked';
  END IF;
END;

CREATE TRIGGER payroll_protect_service_insert BEFORE INSERT ON orders FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM payroll_days WHERE company_id=NEW.companyId AND branch_id=NEW.branchId
    AND business_date=DATE(NEW.date) AND status IN ('approved','paid')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Payroll day is locked';
  END IF;
END;

CREATE TRIGGER payroll_retain_service_lines BEFORE DELETE ON orders FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Use an audited service status correction';
