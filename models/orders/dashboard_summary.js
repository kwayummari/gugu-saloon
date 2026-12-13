const { timedQuery } = require('../../database/timed_query');
const connectionPoolWithRetry = require('../../database/db_connection');
const { reportFilters } = require('../../services/requestFilters');
// Aggregate in the database; never send receipt lines or worker-service lists for dashboard counts.
const summaryQuery = `SELECT sales.*, costs.expenses, staff.staff FROM
  (SELECT COUNT(DISTINCT COALESCE(o.order_id, -o.id)) AS customers,
    COUNT(DISTINCT CASE WHEN COALESCE(o.service_type,'hairdressing')='hairdressing' THEN COALESCE(o.order_id, -o.id) END) AS hairdressingCustomers,
    COUNT(DISTINCT CASE WHEN o.service_type='washing' THEN COALESCE(o.order_id, -o.id) END) AS washingCustomers,
    COUNT(DISTINCT CASE WHEN o.service_type='kuchambua' THEN COALESCE(o.order_id, -o.id) END) AS kuchambuaCustomers,
    COALESCE(SUM(CASE WHEN COALESCE(o.service_type,'hairdressing')='hairdressing' THEN COALESCE(o.service_amount,hs.amount) END),0) AS hairdressingRevenue,
    COALESCE(SUM(CASE WHEN o.service_type='washing' THEN COALESCE(o.service_amount,hs.amount) END),0) AS washingRevenue,
    COALESCE(SUM(CASE WHEN o.service_type='kuchambua' THEN COALESCE(o.service_amount,hs.amount) END),0) AS kuchambuaRevenue,
    COALESCE(SUM(COALESCE(o.service_amount,hs.amount)),0) AS revenue,
    COALESCE(SUM(COALESCE(o.worker_amount,hs.hairDresserAmount)),0) AS pay,
    COALESCE(SUM(COALESCE(o.office_amount,hs.officeAmount)),0) AS office
    FROM orders o LEFT JOIN hairStyle hs ON hs.id=o.hairStyleId
    LEFT JOIN shifts sh ON sh.id=o.shift_id
    WHERE o.service_status='completed' AND o.companyId=? AND o.branchId=? AND o.date >= ? AND o.date < DATE_ADD(?, INTERVAL 1 DAY)
    AND COALESCE(sh.shift_type,'full_day') IN (?)) sales
  CROSS JOIN (SELECT COALESCE(SUM(ex.amount),0) AS expenses FROM expenses ex
    JOIN shifts expense_shift ON expense_shift.id=ex.shift_id
    WHERE ex.companyId=? AND ex.branchId=? AND ex.date >= ? AND ex.date < DATE_ADD(?, INTERVAL 1 DAY)
    AND expense_shift.shift_type IN (?)) costs
  CROSS JOIN (SELECT COUNT(*) AS staff FROM hairdresser WHERE companyId=? AND branchId=?) staff`;
async function dashboardSummary(req, res) {
  try {
    const { companyId:c, branchId:b, startDate:s, endDate:e, shiftTypes:t } = reportFilters(req);
    const rawPool = (await connectionPoolWithRetry()).promise();
    const pool = { query: (sql, params) => timedQuery(rawPool, sql, params, 'dashboard_summary') };
    const [[summary]] = await pool.query(summaryQuery, [c,b,s,e,t,c,b,s,e,t,c,b]);
    res.status(200).json({ message: 'Dashboard summary fetched successfully', summary });
  } catch (error) {
    if (!error.status) console.error('Dashboard summary failed:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load dashboard summary.' });
  }
}
module.exports = { dashboardSummary, summaryQuery };
