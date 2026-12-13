const { lockPayrollDay, requireOpen } = require('./payrollReconciliation');
const { workerRoleSql } = require('./workerRoles');
const { createHash } = require('node:crypto');

const SERVICE_TYPES = ['hairdressing', 'washing', 'kuchambua'];
class OrderError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;

function normalizeOrder(input, actor) {
  const companyId = Number(input.companyId);
  const branchId = Number(input.branchId);
  const managerId = Number(actor?.id);
  if (!actor || !positiveId(companyId) || !positiveId(branchId) || !positiveId(managerId) || companyId !== Number(actor.companyId) || branchId !== Number(actor.branch)
    || (input.managerId != null && Number(input.managerId) !== managerId)) {
    throw new OrderError('The order must belong to your account and branch.', 403);
  }
  const name = String(input.name ?? '').trim();
  const phone = String(input.phone ?? '').trim().replace(/[\s-]/g, '').replace(/^\+/, '');
  const receiptNumber = String(input.randomNumber ?? '').trim();
  const requestKey = String(input.requestId ?? receiptNumber).trim();
  if (!name || name.length > 255 || !/^\d{9,15}$/.test(phone)
    || !/^\d{6}$/.test(receiptNumber) || !/^[a-zA-Z0-9_-]{6,80}$/.test(requestKey)) {
    throw new OrderError('Provide a customer name, valid phone and six-digit receipt number.');
  }
  let services = input.services;
  if (typeof services === 'string') {
    try { services = JSON.parse(services); } catch { throw new OrderError('Services must be a valid list.'); }
  }
  // Keep existing single-service clients working during rollout.
  if (services === undefined) services = [{ serviceId: input.hairStyleId, workerId: input.hairDresserId }];
  if (!Array.isArray(services) || services.length < 1 || services.length > 3) {
    throw new OrderError('Choose one to three services: hairstyle, washing and/or kuchambua.');
  }
  const items = services.map((item) => ({ serviceId: Number(item?.serviceId), workerId: Number(item?.workerId) }));
  if (items.some((item) => !positiveId(item.serviceId) || !positiveId(item.workerId))
    || new Set(items.map((item) => item.serviceId)).size !== items.length) {
    throw new OrderError('Each service needs one worker; do not add the same service twice.');
  }
  const order = { companyId, branchId, managerId, name, phone, receiptNumber, requestKey, items };
  order.requestHash = createHash('sha256').update(JSON.stringify({ ...order, items: [...items].sort((a, b) => a.serviceId - b.serviceId) })).digest('hex');
  return order;
}

function cents(value) {
  const raw = String(value ?? '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new OrderError('A service has an invalid price or pay amount.');
  const [whole, fraction = ''] = raw.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > 999999999999) throw new OrderError('A service amount is too large.');
  return amount;
}
const decimal = (amount) => (amount / 100).toFixed(2);
function validateServiceCombination(lines) {
  const count = (type) => lines.filter(line => line.serviceType === type).length;
  if (lines.length < 1 || lines.some(line => !SERVICE_TYPES.includes(line.serviceType)) || count('hairdressing') > 1 || count('washing') > 1 || count('kuchambua') > 1 || lines.length > 3) {
    throw new OrderError('Choose at most one hairstyle, one washing and one kuchambua service. Each selected service needs an assigned worker.');
  }
}
function businessDate(now = new Date()) {
  // Salon business days run from 08:00 EAT to 07:59 EAT, independently of host timezone.
  const shifted = new Date(now.getTime() + 3 * 3600000 - 8 * 3600000);
  return shifted.toISOString().slice(0, 10);
}

async function savedReceipt(connection, row, replayed) {
  const [rows] = await connection.query(`SELECT id, hairStyleId AS serviceId, hairDresserId AS workerId, service_name AS name, worker_name AS workerName,
    service_type AS serviceType, service_amount AS amount, worker_amount AS workerAmount, office_amount AS officeAmount
    FROM orders WHERE order_id = ? ORDER BY id`, [row.id]);
  return {
    id: row.id, receiptNumber: row.receipt_number, name: row.customer_name, phone: row.customer_phone,
    date: row.business_date, shiftId: row.shift_id, totalAmount: Number(row.total_amount), replayed,
    services: rows.map((line) => ({ id: line.id, serviceId: line.serviceId, workerId: line.workerId,
      name: line.name, workerName: line.workerName, serviceType: line.serviceType,
      amount: Number(line.amount), workerAmount: Number(line.workerAmount), officeAmount: Number(line.officeAmount) })),
  };
}

async function createOrder(pool, input, actor) {
  const order = normalizeOrder(input, actor);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const date = businessDate();
    const payrollStatus = await lockPayrollDay(connection, order.companyId, order.branchId, date);
    const findReceipt = async () => {
      const [rows] = await connection.query(`SELECT id, request_hash, receipt_number, customer_name, customer_phone, shift_id, total_amount,
        DATE_FORMAT(business_date, '%Y-%m-%d') AS business_date FROM order_receipts
        WHERE company_id = ? AND branch_id = ? AND (request_key = ? OR receipt_number = ?) FOR UPDATE`,
      [order.companyId, order.branchId, order.requestKey, order.receiptNumber]);
      return rows[0];
    };
    const existing = await findReceipt();
    if (existing) {
      if (existing.request_hash !== order.requestHash) throw new OrderError('This receipt or request was already used for a different order.', 409);
      const receipt = await savedReceipt(connection, existing, true);
      await connection.commit();
      return receipt;
    }
    requireOpen(payrollStatus);
    const [legacy] = await connection.query('SELECT id FROM orders WHERE companyId = ? AND branchId = ? AND receiptNumber = ? LIMIT 1',
      [order.companyId, order.branchId, order.receiptNumber]);
    if (legacy.length) throw new OrderError('Receipt number already exists. Start a new order to generate another number.', 409);
    const [shifts] = await connection.query(`SELECT * FROM shifts WHERE branch_id = ? AND manager_id = ? AND status = 'active'
      ORDER BY start_time DESC LIMIT 1 FOR UPDATE`, [order.branchId, order.managerId]);
    if (!shifts.length) throw new OrderError('Start your shift before creating an order.', 403);
    const lines = [];
    for (const item of order.items) {
      const [services] = await connection.query(`SELECT s.*, w.name AS workerName FROM hairStyle s
        JOIN hairdresser w ON w.id = ? AND w.branchId = s.branchId AND w.companyId = s.companyId
        WHERE s.id = ? AND s.companyId = ? AND s.branchId = ? AND w.worker_role = ${workerRoleSql()} LIMIT 1 FOR UPDATE`,
      [item.workerId, item.serviceId, order.companyId, order.branchId]);
      const service = services[0];
      if (!service) throw new OrderError('A selected service or worker is unavailable at this branch. Refresh and select again.');
      if (!SERVICE_TYPES.includes(service.service_type)) throw new OrderError('This service has an invalid category.');
      const amount = cents(service.amount), workerAmount = cents(service.hairDresserAmount);
      if (workerAmount > amount) throw new OrderError('Worker pay cannot exceed the service price. Correct the service settings.');
      lines.push({ ...item, name: service.name, workerName: service.workerName, serviceType: service.service_type,
        amount, workerAmount, officeAmount: cents(service.officeAmount), costOfHair: cents(service.costOfHair ?? 0), beadsAmount: cents(service.vishanga ?? 0) });
    }
    validateServiceCombination(lines);
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const [header] = await connection.query(`INSERT INTO order_receipts
      (company_id, branch_id, manager_id, shift_id, receipt_number, request_key, request_hash, customer_name, customer_phone, business_date, total_amount)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [order.companyId, order.branchId, order.managerId, shifts[0].id,
      order.receiptNumber, order.requestKey, order.requestHash, order.name, order.phone, date, decimal(total)]);
    for (const line of lines) {
      await connection.query(`INSERT INTO orders
        (name, phone, hairStyleId, hairDresserId, receiptNumber, companyId, branchId, date, shift_id, order_id,
         service_type, service_name, worker_name, service_amount, worker_amount, office_amount, cost_of_hair, beads_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [order.name, order.phone, line.serviceId,
        line.workerId, order.receiptNumber, order.companyId, order.branchId, date, shifts[0].id, header.insertId,
        line.serviceType, line.name, line.workerName, decimal(line.amount), decimal(line.workerAmount),
        decimal(line.officeAmount), decimal(line.costOfHair), decimal(line.beadsAmount)]);
    }
    await connection.commit();
    return { id: header.insertId, receiptNumber: order.receiptNumber, name: order.name, phone: order.phone, date,
      shiftId: shifts[0].id, totalAmount: Number(decimal(total)), replayed: false,
      services: lines.map((line) => ({ ...line, amount: Number(decimal(line.amount)), workerAmount: Number(decimal(line.workerAmount)),
        officeAmount: Number(decimal(line.officeAmount)), costOfHair: Number(decimal(line.costOfHair)), beadsAmount: Number(decimal(line.beadsAmount)) })) };
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_LOCK_DEADLOCK' || error.code === 'ER_LOCK_WAIT_TIMEOUT') throw new OrderError('Another request is being saved. Retry this same order.', 503);
    if (error.code === 'ER_DUP_ENTRY') throw new OrderError('This receipt is already in use. Retry the same request to retrieve it.', 409);
    throw error;
  } finally { connection.release(); }
}
module.exports = { createOrder, normalizeOrder, businessDate, cents, OrderError, SERVICE_TYPES, validateServiceCombination };
