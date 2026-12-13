const { body, validationResult } = require('express-validator');
const connectionPoolWithRetry = require('../../database/db_connection');
const { createOrder } = require('../../services/orderService');
const { sendSMS, sendOrderConfirmation } = require('../../services/smsService');
const { getAdminPhone } = require('../settings/admin_settings');

const validateOrderFields = [
  body('name').trim().notEmpty().isLength({ max: 255 }).withMessage('Customer name is required.'),
  body('phone').trim().notEmpty().withMessage('Customer phone is required.'),
];
const money = (value) => Number(value || 0).toLocaleString('en-TZ');

async function notifyOrder(pool, receipt, branchId, companyId) {
  const serviceNames = receipt.services.map((item) => item.name).join(', ');
  const workerNames = receipt.services.map((item) => `${item.name}: ${item.workerName}`).join('; ');
  const [branches] = await pool.query('SELECT * FROM branch WHERE id = ? AND companyId = ?', [branchId, companyId]);
  const branch = branches[0];
  if (!branch) return;
  const lastSent = branch.sms_alert_last_sent_at ? new Date(branch.sms_alert_last_sent_at).getTime() : 0;
  const due = Date.now() - lastSent >= Number(branch.sms_alert_interval_minutes || 60) * 60000;
  const tasks = [sendOrderConfirmation(receipt.phone, receipt.name, serviceNames, workerNames, receipt.receiptNumber, receipt.totalAmount)];
  if (due) {
    const [[stats]] = await pool.query(`SELECT COUNT(DISTINCT COALESCE(o.order_id, -o.id)) AS orderCount,
      COALESCE(SUM(p.amount),0) AS revenue, COALESCE(SUM(p.officeAmount),0) AS office,
      COALESCE(SUM(p.hairDresserAmount),0) AS workerAmount
      FROM orders o JOIN order_service_prices p ON p.order_line_id = o.id
      WHERE o.service_status='completed' AND o.companyId = ? AND o.branchId = ? AND o.date = ?`, [companyId, branchId, receipt.date]);
    const [[expenses]] = await pool.query('SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE companyId = ? AND branchId = ? AND date = ?', [companyId, branchId, receipt.date]);
    const values = { receipt: receipt.receiptNumber, customer: receipt.name, phone: receipt.phone, service: serviceNames,
      hairdresser: workerNames, amount: money(receipt.totalAmount), branchName: branch.name,
      time: new Date().toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' }), orderCount: stats.orderCount,
      revenue: money(stats.revenue), office: money(stats.office), hairdresserAmount: money(stats.workerAmount),
      expenses: money(expenses.total), netProfit: money(Number(stats.office) - Number(expenses.total)) };
    const template = branch.sms_alert_template || 'NEW ORDER {receipt}\nCustomer: {customer}\nServices: {service}\nWorkers: {hairdresser}\nTotal: {amount} TZS\nBranch: {branchName}\nOrders: {orderCount}\nRevenue: {revenue} TZS\nOffice: {office} TZS\nWorker pay: {hairdresserAmount} TZS\nExpenses: {expenses} TZS';
    const message = template.replace(/{(\w+)}/g, (match, key) => values[key] ?? match);
    tasks.push(getAdminPhone().then((phone) => sendSMS(phone, message)).then(async (result) => {
      if (result.success) await pool.query('UPDATE branch SET sms_alert_last_sent_at = ? WHERE id = ?', [new Date(), branchId]);
    }));
  }
  await Promise.allSettled(tasks);
}

async function registerOrder(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg });
  try {
    const pool = (await connectionPoolWithRetry()).promise();
    const receipt = await createOrder(pool, req.body, req.user);
    if (!receipt.replayed) notifyOrder(pool, receipt, Number(req.body.branchId), Number(req.body.companyId))
      .catch((error) => console.error('Order SMS notification failed:', error.message));
    return res.status(200).json({ message: 'Order created successfully', order: receipt });
  } catch (error) {
    console.error('Order creation failed:', error.message);
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to save the order. Please retry.',
      requiresShift: error.status === 403 && error.message.includes('shift') });
  }
}
module.exports = { validateOrderFields, registerOrder };
