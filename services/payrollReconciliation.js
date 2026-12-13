const { badRequest } = require('./requestFilters');

async function lockPayrollDay(db, companyId, branchId, date) {
  await db.query(`INSERT INTO payroll_days (company_id,branch_id,business_date)
    VALUES (?,?,?) ON DUPLICATE KEY UPDATE status=status`, [companyId, branchId, date]);
  const [[day]] = await db.query(`SELECT status FROM payroll_days
    WHERE company_id=? AND branch_id=? AND business_date=? FOR UPDATE`, [companyId, branchId, date]);
  return day.status;
}

function requireOpen(status) {
  if (status !== 'open') badRequest('Payroll is locked for this business date.', 409);
}

function source(filters) {
  const { companyId, branchId, startDate, endDate, serviceType, shift, workerId } = filters;
  const params = [companyId, branchId, startDate, endDate];
  let where = 'o.companyId=? AND o.branchId=? AND o.date>=? AND o.date<DATE_ADD(?, INTERVAL 1 DAY)';
  if (serviceType) { where += ' AND p.service_type=?'; params.push(serviceType); }
  if (shift) { where += " AND COALESCE(sh.shift_type,'full_day')=?"; params.push(shift); }
  if (workerId) { where += ' AND o.hairDresserId=?'; params.push(workerId); }
  return { params, sql: `WITH service_lines AS (
    SELECT o.id AS serviceLineId, o.order_id AS transactionId, o.receiptNumber, o.name AS customerName,
      p.name AS serviceName, NULLIF(TRIM(o.phone),'') AS customerPhone,
      DATE_FORMAT(o.date,'%Y-%m-%d') AS date, o.hairDresserId AS workerId,
      COALESCE(o.worker_name,w.name) AS workerName, p.service_type AS serviceType,
      o.service_status AS serviceStatus, COALESCE(sh.shift_type,'full_day') AS shift,
      o.worker_amount AS payable, o.worker_name AS verifiedWorkerName, o.service_type AS verifiedCategory,
      CASE WHEN o.hairDresserId > 0 AND (w.id IS NOT NULL OR o.worker_name IS NOT NULL) THEN 1 ELSE 0 END AS assigned,
      CASE WHEN o.order_id IS NOT NULL AND EXISTS (SELECT 1 FROM orders sibling WHERE sibling.order_id=o.order_id AND sibling.hairStyleId=o.hairStyleId AND sibling.service_status='completed' AND sibling.id<>o.id) THEN 2 ELSE 1 END AS copies
    FROM orders o JOIN order_service_prices p ON p.order_line_id=o.id
    LEFT JOIN hairdresser w ON w.id=o.hairDresserId AND w.companyId=o.companyId AND w.branchId=o.branchId
    LEFT JOIN shifts sh ON sh.id=o.shift_id
    WHERE ${where}
  ), classified AS (
    SELECT *, CASE WHEN serviceStatus <> 'completed' THEN serviceStatus
      WHEN assigned=0 THEN 'missing_worker' WHEN copies>1 THEN 'duplicate_assignment'
      WHEN NULLIF(TRIM(verifiedWorkerName),'') IS NULL THEN 'missing_verified_worker'
      WHEN verifiedCategory IS NULL THEN 'missing_verified_category'
      WHEN payable IS NULL OR payable<0 THEN 'missing_verified_pay' ELSE 'matched' END AS reason
    FROM service_lines
  )` };
}

async function reconcile(db, filters, { includeDetails = true } = {}) {
  const { sql, params } = source(filters);
  const [[metrics]] = await db.query(sql + ` SELECT
    COUNT(CASE WHEN serviceStatus='completed' THEN 1 END) AS totalCustomerServices,
    COUNT(CASE WHEN serviceStatus='completed' AND assigned=1 THEN 1 END) AS assignedServices,
    COUNT(CASE WHEN serviceStatus='completed' AND assigned=0 THEN 1 END) AS unassignedServices,
    COUNT(CASE WHEN serviceStatus='completed' AND copies>1 THEN 1 END) AS duplicateAllocations,
    COUNT(CASE WHEN reason='matched' THEN 1 END) AS payrollServiceCount,
    COUNT(CASE WHEN serviceStatus='completed' AND assigned=1 THEN 1 END) AS workerAllocationCount,
    COUNT(DISTINCT CASE WHEN serviceStatus='completed' THEN customerPhone END) AS distinctCustomerPhones,
    COUNT(CASE WHEN serviceStatus<>'completed' THEN 1 END) AS excludedServices,
    COUNT(DISTINCT CASE WHEN serviceStatus='completed' THEN COALESCE(transactionId,-serviceLineId) END) AS transactionCount,
    COALESCE(SUM(CASE WHEN reason='matched' THEN payable ELSE 0 END),0) AS totalWorkerPayable
    FROM classified`, params);
  const status = Number(metrics.totalCustomerServices) === Number(metrics.payrollServiceCount) ? 'matched' : 'discrepancy';
  if (!includeDetails) return { metrics, status };
  const [payroll] = await db.query(sql + ` SELECT workerId, workerId AS hairDresserId,
    MAX(workerName) AS workerName, MAX(workerName) AS hairDresserName, serviceType,
    MIN(date) AS date, COUNT(*) AS serviceCount, SUM(payable) AS totalPay,
    SUM(payable) AS totalHairDresserAmount
    FROM classified WHERE reason='matched' GROUP BY workerId,serviceType ORDER BY workerName,workerId`, params);
  const [issues] = await db.query(sql + ` SELECT serviceLineId,transactionId,receiptNumber,date,workerId,workerName,
    serviceType,shift,reason FROM classified WHERE ${filters.includeMatched ? 'TRUE' : "reason<>'matched'"}
    ORDER BY (serviceStatus='completed') DESC,date,serviceLineId LIMIT ? OFFSET ?`, [...params,100,filters.offset ?? 0]);
  return { metrics, status, payroll, issues };
}

async function workerServices(db, filters) {
  const { sql, params } = source(filters);
  const [rows] = await db.query(sql + ` SELECT serviceLineId, receiptNumber, customerName,
    serviceName, date, shift, payable FROM classified WHERE reason='matched'
    ORDER BY date DESC, serviceLineId DESC LIMIT 51 OFFSET ?`, [...params, filters.offset]);
  return { services: rows.slice(0, 50), hasMore: rows.length > 50 };
}

module.exports = { lockPayrollDay, requireOpen, reconcile, workerServices };
