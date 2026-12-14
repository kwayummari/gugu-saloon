const { reconcile } = require('../services/payrollReconciliation');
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
    CREATE TABLE hairdresser (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100), branchId INT, companyId INT);
    CREATE TABLE hairDressing (id INT AUTO_INCREMENT PRIMARY KEY, hairStyleId INT, hairdresserId INT, status INT DEFAULT 1);
    CREATE TABLE shifts (id INT PRIMARY KEY, branch_id INT, manager_id INT, manager_name VARCHAR(100), shift_type VARCHAR(20), start_time DATETIME, status VARCHAR(20));
    CREATE TABLE orders (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255), phone VARCHAR(30), hairStyleId INT, hairDresserId INT, receiptNumber VARCHAR(40), companyId INT, branchId INT, date DATE, shift_id INT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE company_settings (id INT PRIMARY KEY, admin_phone VARCHAR(30));
    INSERT INTO company_settings VALUES (1, '0712345678');
    CREATE TABLE expenses_type (id INT PRIMARY KEY,name VARCHAR(80),companyId INT);
    INSERT INTO expenses_type VALUES (1,'Rent',1),(2,'Other company expense',2);
    CREATE TABLE expenses (id INT PRIMARY KEY, amount DECIMAL(12,2), companyId INT, branchId INT, date DATE, shift_id INT,expense_type_id INT DEFAULT 1);
    CREATE TABLE roles (id INT PRIMARY KEY,name VARCHAR(80),companyId INT);
    INSERT INTO roles VALUES (1,'Admin',1),(3,'Other company role',2);
    CREATE TABLE permission (id INT PRIMARY KEY,roleId INT,menuId INT,name VARCHAR(80));
    INSERT INTO permission VALUES (1,1,5,'Services'),(2,1,5,'Services duplicate menu'),(3,3,6,'Other company');
    CREATE TABLE submenu (id INT PRIMARY KEY,menuId INT,name VARCHAR(80),url VARCHAR(120),crud INT);
    INSERT INTO submenu VALUES (1,5,'Services','/hairstyle',2),(2,6,'Other company','/other',2);
    CREATE TABLE inventory (id INT PRIMARY KEY,name VARCHAR(80),companyId INT,branchId INT);
    INSERT INTO inventory VALUES (1,'Company 1 stock',1,1),(2,'Other company stock',2,2);
    CREATE TABLE purchase (id INT PRIMARY KEY,companyId INT,supplierId INT,status INT,branchId INT,inventoryId INT);
    INSERT INTO purchase VALUES (1,1,1,0,1,1),(2,2,1,0,2,2);
    CREATE TABLE user (id INT PRIMARY KEY,shift_type VARCHAR(20));
    INSERT INTO user VALUES (1,'day'),(2,'night');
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
  await pool.query(fs.readFileSync('database/migrations/014_worker_roles.sql', 'utf8'));
  await pool.query(fs.readFileSync('database/migrations/015_api_performance_indexes.sql', 'utf8'));
  await pool.query(fs.readFileSync('database/migrations/015_api_performance_indexes.sql', 'utf8'));
  await pool.query(fs.readFileSync('database/migrations/016_payroll_reconciliation.sql','utf8'));
  await pool.query("UPDATE orders SET worker_name='Mary',worker_amount=12000,service_type='hairdressing' WHERE receiptNumber='111111'");
  await pool.query("UPDATE hairdresser SET worker_role=CASE id WHEN 2 THEN 'washer' WHEN 3 THEN 'mchambuzi' ELSE 'hairdresser' END");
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
    const { payroll: rows } = await reconcile(pool,{companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),serviceType:type});
    assert.equal(rows.length, 1); assert.equal(rows[0].workerId, worker); assert.equal(Number(rows[0].totalPay), pay);
  }
  const [[customers]] = await pool.query(queries.getAllCustomersCount, [businessDate(),businessDate(),1,1,['day','full_day']]); assert.equal(customers.customerCount, 2);
  const [[shift]] = await pool.query(queries.getShiftStatistics, [1]); assert.equal(shift.orderCount, 2); assert.equal(Number(shift.totalRevenue), 75000);
  const filters = [1,1,['day','full_day'],businessDate(),businessDate()];
  for (const query of [queries.getOrders, queries.getOrdersByRange]) {
    const [rows] = await pool.query(query, [...filters,filters[2],1,1,businessDate(),businessDate()]);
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
test('workers can work both shifts but cannot perform services outside their one role', { skip: !enabled }, async () => {
  await createOrder(pool,input('555555',[{serviceId:1,workerId:1},{serviceId:2,workerId:2}]),actor);
  await createOrder(pool,{...input('666666',[{serviceId:1,workerId:1}]),managerId:2},{...actor,id:2});
  const { payroll: styling } = await reconcile(pool,{companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),serviceType:'hairdressing'}); assert.equal(Number(styling[0].totalPay),48000);
  await assert.rejects(createOrder(pool,input('777777',[{serviceId:2,workerId:1}]),actor), /unavailable/);
  const { payroll: washing } = await reconcile(pool,{companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),serviceType:'washing'}); assert.equal(Number(washing.find((row)=>row.workerId===2).totalPay),4000);
});

test('worker roles filter even enabled assignments and preserve historical payroll', { skip: !enabled }, async () => {
  const { payroll: before } = await reconcile(pool,{companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),serviceType:'hairdressing'});
  const [washing] = await pool.query(queries.getHairDresserById,[2,1,1]);
  assert.deepEqual(washing.map(row=>row.hairdresserId),[2]);
  await pool.query("UPDATE hairdresser SET worker_role='washer' WHERE id=1");
  const [eligible] = await pool.query(queries.getHairDresserById,[2,1,1]);
  assert.ok(eligible.some(row=>row.hairdresserId===1));
  const [stylists] = await pool.query(queries.getHairDresserById,[1,1,1]);
  assert.ok(!stylists.some(row=>row.hairdresserId===1));
  const { payroll: after } = await reconcile(pool,{companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),serviceType:'hairdressing'});
  assert.deepEqual(after,before);
  await pool.query("UPDATE hairdresser SET worker_role='hairdresser' WHERE id=1");
});
test('registration and editing save one role and enable only matching services', { skip: !enabled }, async () => {
  const dbPath = require.resolve('../database/db_connection');
  const previous = require.cache[dbPath];
  require.cache[dbPath] = { id:dbPath, filename:dbPath, loaded:true, exports:async()=>({promise:()=>pool}) };
  try {
    const {registerWorker,editWorker} = require('../models/hairdresser/worker_registration');
    const invoke=async(handler,body,user={...actor,role:1})=>{
      let code=200, payload;
      await handler({body,user},{status(value){code=value;return this;},json(value){payload=value;return this;}});
      return {code,payload};
    };
    const created=await invoke(registerWorker,{name:'New Washer',branch:1,companyId:1,workerRole:'washer'});
    assert.equal(created.code,200);const id=created.payload.workerId;
    let [[worker]]=await pool.query('SELECT * FROM hairdresser WHERE id=?',[id]);
    assert.equal(worker.worker_role,'washer');
    const [assignments]=await pool.query('SELECT hairStyleId FROM hairDressing WHERE hairdresserId=?',[id]);
    assert.deepEqual(assignments,[]); // Availability comes directly from the role, not stored links.
    const edited=await invoke(editWorker,{name:'New Washer',id,workerRole:'mchambuzi'});
    assert.equal(edited.code,200);
    [[worker]]=await pool.query('SELECT * FROM hairdresser WHERE id=?',[id]);assert.equal(worker.worker_role,'mchambuzi');
    const [washers]=await pool.query(queries.getHairDresserById,[2,1,1]);assert.ok(!washers.some(row=>row.hairdresserId===id));
    const [wachambuzi]=await pool.query(queries.getHairDresserById,[3,1,1]);assert.ok(wachambuzi.some(row=>row.hairdresserId===id));
    assert.equal((await invoke(editWorker,{name:'Bad edit',id,workerRole:['washer','mchambuzi']})).code,400);
    assert.equal((await invoke(editWorker,{name:'Cross branch',id,workerRole:'washer'},{...actor,branch:2,role:2})).code,403);
    [[worker]]=await pool.query('SELECT * FROM hairdresser WHERE id=?',[id]);assert.equal(worker.name,'New Washer');
  } finally { if(previous)require.cache[dbPath]=previous;else delete require.cache[dbPath]; }
});

test('role availability covers every matching service even with missing or disabled legacy assignments', { skip: !enabled }, async () => {
  await pool.query('UPDATE hairDressing SET status=0 WHERE hairStyleId=1 AND hairdresserId=1');
  await pool.query('DELETE FROM hairDressing WHERE hairStyleId=1 AND hairdresserId=4');
  const [workers]=await pool.query(queries.getHairDresserById,[1,1,1]);
  assert.deepEqual(workers.map(row=>row.hairdresserId).sort((a,b)=>a-b),[1,4]);
  const receipt=await createOrder(pool,input('888888',[{serviceId:1,workerId:4}]),actor);
  assert.equal(receipt.services[0].workerName,'Mary');
  const [services]=await pool.query(queries.get_hairdressing2,[4]);
  assert.ok(services.some(row=>row.hairStyleId===1));
  assert.ok(!services.some(row=>row.hairStyleId===2||row.hairStyleId===3));
  const [washerServices]=await pool.query(queries.get_hairdressing2,[2]);
  assert.deepEqual(washerServices.map(row=>row.hairStyleId),[2]);
});

test('authenticated admin and mobile HTTP contracts work together on the optimized API', { skip: !enabled }, async () => {
  const express = require('express');
  const jwt = require('jsonwebtoken');
  const dbPath = require.resolve('../database/db_connection');
  const smsPath = require.resolve('../services/smsService');
  const previousDb = require.cache[dbPath], previousSms = require.cache[smsPath];
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-performance-test-secret';
  const callbackPool = { promise: () => pool, query(sql, params, callback) {
    if (typeof params === 'function') { callback=params; params=undefined; }
    pool.query(sql,params).then(([rows])=>callback(null,rows),callback);
  } };
  require.cache[dbPath] = { id:dbPath,filename:dbPath,loaded:true,exports:async()=>callbackPool };
  require.cache[smsPath] = { id:smsPath,filename:smsPath,loaded:true,exports:{sendSMS:async()=>({success:false}),sendOrderConfirmation:async()=>({success:false}),sendLoginNotification:async()=>({success:false})} };
  let server;
  try {
    // Reload controllers previously invoked by direct registration tests.
    for (const file of ['../models/hairdresser/worker_registration','../models/hairdresser/get_hairdresser','../models/orders/dashboard_summary']) delete require.cache[require.resolve(file)];
    const app = express(); app.use(express.json()); app.use(express.urlencoded({extended:true}));
    app.use('/api',require('../routes/routes'));
    server = await new Promise(resolve=>{const value=app.listen(0,'127.0.0.1',()=>resolve(value));});
    const base='http://127.0.0.1:'+server.address().port+'/api/';
    const token=jwt.sign({...actor,role:1},process.env.JWT_SECRET,{expiresIn:'5m'});
    async function post(endpoint,body,form=false,authenticated=true){
      const response=await fetch(base+endpoint,{method:'POST',headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json',...(authenticated?{Authorization:'Bearer '+token}:{})},body:form?new URLSearchParams(body):JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    }
    const filters={companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate(),orderStatus:1};
    assert.equal((await post('getDashboardSummary',filters,false,false)).status,401);
    const branches=await post('getBranch',{companyId:1});
    assert.equal(branches.status,200);assert.equal(branches.body.businessDate,businessDate());
    const choices=await post('getExpenses',{companyId:'1',branchId:'1'},true);
    const choicesAdmin=await post('getExpensesType',{companyId:1});
    assert.equal(choices.status,200);assert.deepEqual(choices.body.data,choicesAdmin.body.expenses);
    assert.deepEqual(choices.body.data.map(row=>row.name),['Rent']);
    assert.equal((await post('getExpenses',{companyId:'2'},true)).status,403);
    const permissions=await post('getPermission',{id:1});
    assert.equal(permissions.status,200,JSON.stringify(permissions.body));assert.equal(permissions.body.contents.length,2);
    assert.equal(permissions.body.contents[0].submenu[0].url,'/hairstyle');
    assert.equal(permissions.body.contents[1].submenu[0].url,'/hairstyle');
    assert.deepEqual((await post('getPermission',{id:3})).body.contents,[]);
    const products=await post('products',{companyId:1});
    assert.equal(products.status,200);assert.deepEqual(products.body.products.map(row=>row.name),['Company 1 stock']);
    assert.equal(products.body.products[0].branch,'Test Branch');
    const purchases=await post('get_purchases',{companyId:1,supplierId:1});
    assert.equal(purchases.status,200,JSON.stringify(purchases.body));assert.equal(purchases.body.orders.length,1);
    assert.equal(purchases.body.orders[0].inventoryDetails.name,'Company 1 stock');assert.equal(purchases.body.orders[0].branchDetails.name,'Test Branch');
    assert.equal((await post('products',{companyId:2})).status,403);
    const roles=await post('getAllRoles',{companyId:1});assert.deepEqual(roles.body.roles.map(row=>row.id),[1]);
    const rolesGet=await fetch(base+'getRoles',{headers:{Authorization:'Bearer '+token}});
    assert.equal(rolesGet.status,200);assert.equal((await rolesGet.json()).roles[0].permissions.length,2);
    for(const endpoint of ['post_hairDresser','disable_hairdressing','updateHairDressingStatus','delete_hairdresser_hairstyling','reconciliation'])assert.equal((await post(endpoint,{id:1,status:2})).status,410);
    const shift=await post('startShift',{branchId:'1',managerId:'1',managerName:'Test manager'},true);
    assert.equal(shift.status,200,JSON.stringify(shift.body));
    const catalog=await post('getAllHairStyle',{companyId:'1',branchId:'1'},true);
    assert.equal(catalog.status,200);assert.equal(catalog.body.hairStyle.length,3);
    const eligible=await post('getHairDresserById',{styleId:'2'},true);
    assert.equal(eligible.status,200);assert.deepEqual(eligible.body.hairDresser.map(worker=>worker.hairdresserId),[2]);
    const orderBody={...input('919191'),services:JSON.stringify(input('919191').services)};
    const created=await post('addOrder',orderBody,true);
    assert.equal(created.status,200,JSON.stringify(created.body));assert.equal(created.body.order.totalAmount,45000);
    const replay=await post('addOrder',orderBody,true);
    assert.equal(replay.body.order.id,created.body.order.id);assert.equal(replay.body.order.replayed,true);
    const payroll=await post('getPayroll',{companyId:'1',branchId:'1',date:businessDate(),serviceType:'washing'},true);
    const detailFilters={companyId:1,branchId:1,date:businessDate(),serviceType:'washing',workerId:2};
    const details=await post('getPayrollWorkerServices',detailFilters);
    assert.equal(details.status,200);
    const washer=payroll.body.payroll.find(row=>row.workerId===2);
    assert.equal(details.body.services.length,washer.serviceCount);
    assert.equal(details.body.services.reduce((sum,row)=>sum+Number(row.payable),0),Number(washer.totalPay));
    assert.ok(details.body.services.some(row=>row.customerName==='Test Customer' && row.receiptNumber==='919191'));
    assert.ok(details.body.services.every(row=>row.serviceName==='Washing'&&!Object.hasOwn(row,'customerPhone')));
    assert.deepEqual((await post('getPayrollWorkerServices',{...detailFilters,shift:'night'})).body.services,[]);
    assert.equal((await post('getPayrollWorkerServices',{...detailFilters,companyId:99})).status,403);
    assert.equal(payroll.status,200);assert.ok(payroll.body.payroll.every(row=>row.serviceType==='washing'));
    const summary=await post('getDashboardSummary',filters);
    const report=await post('getOrdersByRange',filters);
    assert.equal(summary.status,200,JSON.stringify(summary.body));assert.equal(report.status,200,JSON.stringify(report.body));
    assert.equal(Number(summary.body.summary.revenue),Number(report.body.overallTotalAmountPaid));
    assert.equal(Number(summary.body.summary.pay),Number(report.body.overallTotalHairDresserAmount));
    const visits=await post('getAllCustomers',{...filters,page:1,pageSize:2,date:businessDate(),search:'Washing',sort:'amount:desc'});
    assert.equal(visits.status,200,JSON.stringify(visits.body));assert.ok(visits.body.pagination.total>=1);
    assert.ok(visits.body.customers.length<=2);assert.ok(visits.body.customers.every(row=>row.hairStyleName.includes('Washing')));
    const legacy=await post('getHairDresser',{companyId:'1',branchId:'1'},true);
    assert.equal(legacy.status,200);assert.ok(legacy.body.hairDressers.every(worker=>Array.isArray(worker.hairDressing)));
    const workers=await post('getHairDresser',{...filters,page:1,pageSize:1,search:'Mary',sort:'az',includeServices:false});
    assert.equal(workers.status,200);assert.equal(workers.body.pagination.total,2);assert.equal(workers.body.hairDressers.length,1);
    assert.equal('hairDressing' in workers.body.hairDressers[0],false);
    assert.equal((await post('getDashboardSummary',{...filters,companyId:99})).status,403);
    await pool.query("INSERT INTO expenses (id,amount,companyId,branchId,date) VALUES (1,3000,1,1,'2000-01-01')");
    const emptyFilters={...filters,startDate:'2000-01-01',endDate:'2000-01-01'};
    for (const endpoint of ['getOrders','getOrdersByRange']) {
      const empty=await post(endpoint,emptyFilters);
      assert.equal(empty.status,200,JSON.stringify(empty.body));assert.deepEqual(empty.body.orders,[]);
      assert.equal(Number(empty.body.actualExpenses??empty.body.overallTotalExpenses),0);
      assert.equal(Number(empty.body.overallTotalAmountPaid),0);
    }
    // Date ranges must include the whole end date for older DATETIME schemas too.
    await pool.query('ALTER TABLE orders MODIFY date DATETIME');
    await pool.query("INSERT INTO orders (name,phone,hairStyleId,hairDresserId,receiptNumber,companyId,branchId,date,shift_id) VALUES ('Late visit','0712345678',1,1,'929292',1,1,'2000-01-02 18:30:00',1)");
    const lateFilters={...filters,startDate:'2000-01-02',endDate:'2000-01-02'};
    for (const endpoint of ['getOrders','getOrdersByRange','getDashboardSummary']) {
      const late=await post(endpoint,lateFilters);
      assert.equal(late.status,200,JSON.stringify(late.body));
      assert.equal(Number(late.body.summary?.revenue??late.body.overallTotalAmountPaid),30000);
    }
    const lateVisits=await post('getAllCustomers',{...filters,date:'2000-01-02',page:1,pageSize:10});
    assert.equal(lateVisits.status,200,JSON.stringify(lateVisits.body));assert.equal(lateVisits.body.pagination.total,1);
    const emptySummary=await post('getDashboardSummary',emptyFilters);
    assert.equal(Number(emptySummary.body.summary.revenue),0);assert.equal(Number(emptySummary.body.summary.expenses),0);
    await pool.query("INSERT INTO expenses (id,amount,companyId,branchId,date,shift_id) VALUES (2,1200,1,1,'2000-01-01',1),(3,2400,1,1,'2000-01-01',2)");
    const dayExpenses = await post('getDashboardSummary',emptyFilters);
    const nightExpenses = await post('getDashboardSummary',{...emptyFilters,orderStatus:0});
    assert.equal(Number(dayExpenses.body.summary.expenses),1200);
    assert.equal(Number(nightExpenses.body.summary.expenses),2400);
    for (const [orderStatus, amount] of [[1,1200],[0,2400],['all',6600]]) {
      const report = await post('getOrdersByRange',{...emptyFilters,orderStatus});
      assert.equal(report.status,200,JSON.stringify(report.body));
      assert.equal(Number(report.body.actualExpenses),amount);
    }
    const serviceCounts = (summary) => [summary.hairdressingCustomers, summary.washingCustomers, summary.kuchambuaCustomers].map(Number);
    assert.deepEqual(serviceCounts(emptySummary.body.summary),[0,0,0]);
    const legacySummary = await post('getDashboardSummary',{...filters,startDate:'2000-01-02',endDate:'2000-01-02'});
    assert.deepEqual(serviceCounts(legacySummary.body.summary),[1,0,0]);
    const serviceRevenue = (row) => [row.hairdressingRevenue, row.washingRevenue, row.kuchambuaRevenue].map(Number);
    assert.deepEqual(serviceRevenue(emptySummary.body.summary),[0,0,0]);
    assert.deepEqual(serviceRevenue(legacySummary.body.summary),[30000,0,0]);
    assert.equal(serviceRevenue(summary.body.summary).reduce((sum, amount) => sum + amount, 0),Number(summary.body.summary.revenue));
    assert.ok(serviceCounts(summary.body.summary).every(count => count > 0 && count <= Number(summary.body.summary.customers)));

    const historical = {companyId:1,branchId:1,date:'2000-01-02'};
    const verified = { ...historical, reason:'Checked original receipt', workerId:1,workerAmount:'12000',serviceType:'hairdressing' };
    const getHistorical = async () => (await post('getPayroll',historical)).body;
    const beforeCorrection = await getHistorical();
    assert.equal(beforeCorrection.reconciliation.status,'discrepancy');
    assert.equal(beforeCorrection.reconciliation.metrics.payrollServiceCount,0);
    const serviceLineId=beforeCorrection.reconciliation.issues[0].serviceLineId;
    const decision = action => post('payrollTransition',{...historical,action,reason:'Verified payroll review'});
    assert.equal((await decision('approve')).status,409);
    assert.equal((await post('correctPayrollService',{...verified,serviceLineId})).status,200);
    for(const state of ['cancelled','refunded','deleted','completed']){
      assert.equal((await post('correctPayrollService',{...historical,serviceLineId,serviceStatus:state,reason:'Status verification'})).status,200);
      assert.equal((await getHistorical()).reconciliation.metrics.payrollServiceCount,state==='completed'?1:0);
    }
    assert.equal((await decision('approve')).status,200);
    assert.equal((await post('correctPayrollService',{...verified,serviceLineId,workerAmount:'999'})).status,409);
    await assert.rejects(pool.query('UPDATE orders SET worker_amount=1 WHERE id=?',[serviceLineId]),/locked/);
    assert.equal((await decision('reopen')).status,200);
    assert.equal((await post('correctPayrollService',{...verified,serviceLineId,workerId:4,workerAmount:'11000'})).status,200);
    assert.equal((await decision('approve')).status,200);
    assert.equal((await decision('pay')).status,200);
    assert.equal((await decision('reopen')).status,409);
    assert.equal(Number((await getHistorical()).payroll[0].totalPay),11000);
    const [[audit]]=await pool.query('SELECT COUNT(*) AS total FROM payroll_audit WHERE business_date=?',['2000-01-02']);
    assert.equal(audit.total,10);
    const allToday={companyId:1,branchId:1,startDate:businessDate(),endDate:businessDate()};
    const orderDuringRead={...input('939393'),services:JSON.stringify(input('939393').services)};
    const [createdDuringRead, reportDuringWrite] = await Promise.all([
      post('addOrder',orderDuringRead,true), post('getPayroll',allToday),
    ]);
    assert.equal(createdDuringRead.status,200);
    assert.equal(reportDuringWrite.body.reconciliation.status,'matched');
    const latest=await post('getPayroll',allToday);
    assert.ok([0,3].includes(latest.body.reconciliation.metrics.payrollServiceCount -
      reportDuringWrite.body.reconciliation.metrics.payrollServiceCount));
    const [[sourceLine]]=await pool.query("SELECT id FROM orders WHERE order_id=? AND service_type='washing'",[createdDuringRead.body.order.id]);
    await pool.query(`INSERT INTO orders (name,phone,hairStyleId,hairDresserId,receiptNumber,companyId,branchId,date,shift_id,order_id,service_type,worker_name,worker_amount)
      SELECT name,phone,hairStyleId,hairDresserId,receiptNumber,companyId,branchId,date,shift_id,order_id,service_type,worker_name,worker_amount FROM orders WHERE id=?`,[sourceLine.id]);
    const duplicate=await post('getPayroll',allToday);
    assert.equal(duplicate.body.reconciliation.status,'discrepancy');
    assert.equal(duplicate.body.reconciliation.metrics.duplicateAllocations,2);
    const duplicateLine=duplicate.body.reconciliation.issues.find(row=>row.reason==='duplicate_assignment'&&row.serviceLineId!==sourceLine.id);
    assert.equal((await post('correctPayrollService',{...allToday,date:businessDate(),serviceLineId:duplicateLine.serviceLineId,serviceStatus:'deleted',reason:'Verified duplicate fixture'})).status,200);
    const night=await post('getDashboardSummary',{...filters,orderStatus:0});
    const nightReport=await post('getOrdersByRange',{...filters,orderStatus:0});
    assert.equal(Number(night.body.summary.revenue),Number(nightReport.body.overallTotalAmountPaid));
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    if(previousDb)require.cache[dbPath]=previousDb;else delete require.cache[dbPath];
    if(previousSms)require.cache[smsPath]=previousSms;else delete require.cache[smsPath];
    if(previousSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previousSecret;
  }
});

test('direct date filters use the branch/date index on a larger isolated fixture', { skip: !enabled }, async () => {
  const rows = Array.from({length:2000},(_,index)=>[
    'Index fixture','0712345678',1,1,'index_'+index,1,3,
    new Date(Date.UTC(2001,0,1+index%100)).toISOString().slice(0,10),
  ]);
  await pool.query('INSERT INTO orders (name,phone,hairStyleId,hairDresserId,receiptNumber,companyId,branchId,date) VALUES ?', [rows]);
  await pool.query('ANALYZE TABLE orders');
  const [direct] = await pool.query("EXPLAIN SELECT id FROM orders WHERE companyId=1 AND branchId=3 AND date='2001-01-01'");
  const [wrapped] = await pool.query("EXPLAIN SELECT id FROM orders WHERE companyId=1 AND branchId=3 AND DATE(date)='2001-01-01'");
  assert.equal(direct[0].key,'payroll_service_type');
  assert.ok(Number(direct[0].rows)<Number(wrapped[0].rows),JSON.stringify({direct,wrapped}));
  console.log('Isolated date-filter plan:',JSON.stringify({indexedRows:direct[0].rows,wrappedDateRows:wrapped[0].rows}));
});
