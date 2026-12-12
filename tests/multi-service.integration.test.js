const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const mysql = require('mysql2/promise');
const { createOrder, businessDate } = require('../services/orderService');
const queries = require('../database/queries');
const enabled = process.env.GUGU_RUN_MYSQL_TESTS === '1';
let pool;
const actor = { id: 1, companyId: 1, branch: 1 };
const input = (number, items = [{ serviceId: 1, workerId: 1 }, { serviceId: 2, workerId: 2 }, { serviceId: 3, workerId: 3 }]) => ({
  name: 'Test Customer', phone: '0712345678', randomNumber: number, requestId: 'request_' + number,
  companyId: 1, branchId: 1, managerId: 1, services: items,
});
before(async () => {
  if (!enabled) return;
  pool = mysql.createPool({ host: '127.0.0.1', port: 33317, user: 'root', password: 'gugu-test-only', database: 'gugu_test', multipleStatements: true, dateStrings: true });
  await pool.query(`
    CREATE TABLE branch (id INT PRIMARY KEY, companyId INT, name VARCHAR(50), is_active BOOLEAN DEFAULT TRUE, sms_alert_interval_minutes INT DEFAULT 60, sms_alert_last_sent_at DATETIME NULL, sms_alert_template TEXT NULL);
    CREATE TABLE hairStyle (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(50), description VARCHAR(200), amount DECIMAL(12,2), hairDresserAmount DECIMAL(12,2), officeAmount DECIMAL(12,2), costOfHair DECIMAL(12,2), vishanga DECIMAL(12,2), remainderAmount DECIMAL(12,2), branchId INT, companyId INT);
    CREATE TABLE hairdresser (id INT PRIMARY KEY, name VARCHAR(100), branchId INT, companyId INT);
    CREATE TABLE hairDressing (id INT AUTO_INCREMENT PRIMARY KEY, hairStyleId INT, hairdresserId INT, status INT DEFAULT 1);
    CREATE TABLE shifts (id INT PRIMARY KEY, branch_id INT, manager_id INT, manager_name VARCHAR(100), shift_type VARCHAR(20), start_time DATETIME, status VARCHAR(20));
    CREATE TABLE orders (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255), phone VARCHAR(30), hairStyleId INT, hairDresserId INT, receiptNumber VARCHAR(40), companyId INT, branchId INT, date DATE, shift_id INT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE company_settings (id INT PRIMARY KEY, admin_phone VARCHAR(30));
    INSERT INTO company_settings VALUES (1, '0712345678');
    CREATE TABLE expenses (id INT PRIMARY KEY, amount DECIMAL(12,2), companyId INT, branchId INT, date DATE, shift_id INT);
    INSERT INTO branch (id,companyId,name) VALUES (1,1,'Test Branch');
    INSERT INTO hairStyle (id,name,description,amount,hairDresserAmount,officeAmount,costOfHair,vishanga,remainderAmount,branchId,companyId) VALUES
      (1,'Braids','Hair styling',30000,12000,18000,0,0,0,1,1),(2,'Washing','Washing',5000,2000,3000,0,0,0,1,1),(3,'Kuchambua','Kuchambua',10000,4000,6000,0,0,0,1,1);
    INSERT INTO hairdresser VALUES (1,'Mary',1,1),(2,'Rose',1,1),(3,'John',1,1),(4,'Mary',1,1);
    INSERT INTO hairDressing (hairStyleId,hairdresserId,status) VALUES (1,1,1),(2,2,1),(3,3,1),(2,1,1),(1,4,1);
    INSERT INTO shifts VALUES (1,1,1,'Day Manager','day',NOW(),'active'),(2,1,2,'Night Manager','night',NOW(),'active');
    INSERT INTO orders (name,phone,hairStyleId,hairDresserId,receiptNumber,companyId,branchId,date,shift_id) VALUES ('Legacy customer','0712345678',1,1,'111111',1,1,'${businessDate()}',1);
  `);
  await pool.query(fs.readFileSync('database/migrations/012_add_hairdresser_registration_date.sql', 'utf8'));
  await pool.query(fs.readFileSync('database/migrations/013_multi_service_orders.sql', 'utf8'));
  await pool.query("UPDATE hairStyle SET service_type = CASE id WHEN 2 THEN 'washing' WHEN 3 THEN 'kuchambua' ELSE 'hairdressing' END");
});
after(async () => { if (pool) await pool.end(); });

test('one receipt saves hairstyle, washing and kuchambua with three separate pay allocations', { skip: !enabled }, async () => {
  const receipt = await createOrder(pool, input('222222'), actor);
  assert.equal(receipt.totalAmount, 45000);
  assert.deepEqual(receipt.services.map((line) => line.workerAmount), [12000, 2000, 4000]);
  const [[counts]] = await pool.query('SELECT COUNT(*) AS lineCount, COUNT(DISTINCT order_id) AS receipts FROM orders WHERE order_id IS NOT NULL');
  assert.equal(counts.lineCount, 3); assert.equal(counts.receipts, 1);
  const replay = await createOrder(pool, input('222222'), actor);
  assert.equal(replay.id, receipt.id); assert.equal(replay.replayed, true);
  assert.equal(replay.date, receipt.date); assert.equal(replay.services[0].serviceId,1); assert.equal(replay.services[0].workerId,1);
  const [[headers]] = await pool.query('SELECT COUNT(*) AS total FROM order_receipts'); assert.equal(headers.total, 1);
});
test('a changed retry, an unavailable assignment, and cross-branch requests are rejected', { skip: !enabled }, async () => {
  await assert.rejects(createOrder(pool, { ...input('222222'), name: 'Changed' }, actor), (error) => error.status === 409);
  await assert.rejects(createOrder(pool, input('333333', [{ serviceId: 2, workerId: 3 }]), actor), /unavailable/);
  await assert.rejects(createOrder(pool, { ...input('333333'), branchId: 2 }, actor), (error) => error.status === 403);
  const [[headers]] = await pool.query('SELECT COUNT(*) AS total FROM order_receipts'); assert.equal(headers.total, 1);
});
test('failure during service inserts rolls back the header and all service lines', { skip: !enabled }, async () => {
  const failing = { getConnection: async () => {
    const connection = await pool.getConnection(); let inserts = 0;
    return { beginTransaction: () => connection.beginTransaction(), commit: () => connection.commit(), rollback: () => connection.rollback(), release: () => connection.release(),
      query: (sql, params) => { if (sql.includes('INSERT INTO orders') && ++inserts === 2) throw new Error('Simulated connection failure'); return connection.query(sql, params); } };
  } };
  await assert.rejects(createOrder(failing, input('444444'), actor), /Simulated/);
  const [[headers]] = await pool.query("SELECT COUNT(*) AS total FROM order_receipts WHERE receipt_number='444444'"); assert.equal(headers.total, 0);
  const [[lines]] = await pool.query("SELECT COUNT(*) AS total FROM orders WHERE receiptNumber='444444'"); assert.equal(lines.total, 0);
});
test('payroll separates all three service types and reports count the receipt once', { skip: !enabled }, async () => {
  for (const [type, worker, pay] of [['hairdressing',1,24000], ['washing',2,2000], ['kuchambua',3,4000]]) {
    const [rows] = await pool.query(queries.getPayroll, [1,1,businessDate(),type]);
    assert.equal(rows.length, 1); assert.equal(rows[0].workerId, worker); assert.equal(Number(rows[0].totalPay), pay);
  }
  const [[customers]] = await pool.query(queries.getAllCustomersCount, [businessDate(),businessDate(),1,1,['day','full_day']]); assert.equal(customers.customerCount, 2);
  const [[shift]] = await pool.query(queries.getShiftStatistics, [1]); assert.equal(shift.orderCount, 2); assert.equal(Number(shift.totalRevenue), 75000);
  const filters = [1,1,['day','full_day'],businessDate(),businessDate()];
  for (const query of [queries.getOrders, queries.getOrdersByRange]) {
    const [rows] = await pool.query(query, [...filters,...filters,...filters,1,1,businessDate(),businessDate()]);
    assert.equal(rows.length, 4); assert.equal(Number(rows[0].overallTotalAmountPaid),75000);
    assert.equal(new Set(rows.map((row) => row.orderLineId)).size,4);
  }
  const [customersRows] = await pool.query(queries.getAllCustomers,[1,1]); assert.equal(customersRows.length,2);
});
test('new line prices and payroll categories do not change when catalog settings change', { skip: !enabled }, async () => {
  await pool.query("UPDATE hairStyle SET amount=99000, hairDresserAmount=50000, service_type='washing' WHERE id=1");
  const [lines] = await pool.query('SELECT * FROM order_service_prices WHERE order_line_id IN (SELECT id FROM orders WHERE order_id IS NOT NULL)');
  const styling = lines.find((line) => line.service_type==='hairdressing'); assert.equal(Number(styling.amount),30000); assert.equal(Number(styling.hairDresserAmount),12000);
  await pool.query("UPDATE hairStyle SET amount=30000, hairDresserAmount=12000, service_type='hairdressing' WHERE id=1");
});
test('the same worker can earn in different categories and both shifts', { skip: !enabled }, async () => {
  await createOrder(pool,input('555555',[{serviceId:1,workerId:1},{serviceId:2,workerId:1}]),actor);
  await createOrder(pool,{...input('666666',[{serviceId:1,workerId:1}]),managerId:2},{...actor,id:2});
  const [styling] = await pool.query(queries.getPayroll,[1,1,businessDate(),'hairdressing']); assert.equal(Number(styling[0].totalPay),48000);
  const [washing] = await pool.query(queries.getPayroll,[1,1,businessDate(),'washing']); assert.equal(Number(washing.find((row)=>row.workerId===1).totalPay),2000);
});
