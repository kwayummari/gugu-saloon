const connectionPoolWithRetry = require('../../database/db_connection');
const queries = require('../../database/queries');
const { SERVICE_TYPES, businessDate } = require('../../services/orderService');
async function payroll(req, res) {
  try {
    const { companyId, branchId, date, serviceType = 'hairdressing' } = req.body;
    if (!SERVICE_TYPES.includes(serviceType)) return res.status(400).json({ message: 'Invalid payroll service type.' });
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) return res.status(400).json({ message: 'Invalid payroll date.' });
    if (Number(companyId) !== Number(req.user.companyId) || (Number(req.user.role) !== 1 && Number(branchId) !== Number(req.user.branch))) {
      return res.status(403).json({ message: 'You cannot access payroll for this company or branch.' });
    }
    const pool = (await connectionPoolWithRetry()).promise();
    const [rows] = await pool.query(queries.getPayroll, [companyId, branchId, date || businessDate(), serviceType]);
    res.status(200).json({ message: 'Payroll fetched successfully', serviceType, payroll: rows });
  } catch (error) {
    console.error('Payroll failed:', error.message);
    res.status(500).json({ message: 'Unable to load payroll.' });
  }
}
module.exports = { payroll };
