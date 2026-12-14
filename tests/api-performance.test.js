const { test } = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2');
const { poolConfig } = require('../database/pool_config');
const { reportFilters } = require('../services/requestFilters');
const queries = require('../database/queries');
const actor = { companyId: 1, branch: 2, role: 2 };
const filters = { companyId: 1, branchId: 2, startDate: '2026-12-12', endDate: '2026-12-12', orderStatus: 1 };
async function invoke(file, name, body, query, user = actor) {
  const dbPath = require.resolve('../database/db_connection');
  const modulePath = require.resolve('../' + file);
  const previous = require.cache[dbPath], previousModule = require.cache[modulePath];
  const sharedPaths=['../models/orders/report','../models/expenses/expense_types','../models/roles/list_roles'].map(file=>require.resolve(file));
  const sharedPrevious=sharedPaths.map(file=>require.cache[file]);sharedPaths.forEach(file=>delete require.cache[file]);
  const execute = (options, params) => query(typeof options === 'string' ? options : options.sql, params);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: async () => ({ promise: () => ({ query: execute }) }) };
  delete require.cache[modulePath];
  try {
    let status, payload;
    await require(modulePath)[name]({ body, user }, { status(code) { status = code; return this; }, json(value) { payload = value; return this; } });
    return { status, payload };
  } finally {
    if (previous) require.cache[dbPath] = previous; else delete require.cache[dbPath];
    if (previousModule) require.cache[modulePath] = previousModule; else delete require.cache[modulePath];
    sharedPaths.forEach((file,index)=>{if(sharedPrevious[index])require.cache[file]=sharedPrevious[index];else delete require.cache[file];});
  }
}
test('pool settings separate connection count, queue bound and connection timeout', () => {
  const defaults = poolConfig({ DB_CONNECTION_TIMEOUT: '60000', DB_CONNECTION_LIMIT: '-1', DB_QUEUE_LIMIT: '0' });
  assert.equal(defaults.connectionLimit, 10); assert.equal(defaults.queueLimit, 100); assert.equal(defaults.connectTimeout, 10000);
  const custom = poolConfig({ DB_CONNECTION_LIMIT: '12', DB_QUEUE_LIMIT: '50', DB_CONNECT_TIMEOUT_MS: '5000', DB_PORT: '3307' });
  assert.equal(custom.connectionLimit, 12); assert.equal(custom.queueLimit, 50); assert.equal(custom.connectTimeout, 5000); assert.equal(custom.port, 3307);
});
test('optimized reads have a timeout and preserve failures instead of returning empty data', async () => {
  const { timedQuery } = require('../database/timed_query');
  const failure = new Error('Database timed out');
  await assert.rejects(timedQuery({ query: async (options, params) => {
    assert.equal(options.sql, 'SELECT value FROM test');
    assert.ok(Number.isSafeInteger(options.timeout) && options.timeout > 0);
    assert.deepEqual(params, [1]); throw failure;
  } }, 'SELECT value FROM test', [1], 'fixture'), error => error === failure);
});
test('concurrent startup requests wait for the same database initialization', async () => {
  const path = require.resolve('../database/db_connection'), previous = require.cache[path];
  const originalCreatePool = mysql.createPool;
  let ready, acquisitions = 0, releases = 0;
  const pool = { getConnection(callback) { acquisitions++; ready = callback; }, end(callback) { callback?.(); } };
  mysql.createPool = () => pool; delete require.cache[path];
  try {
    const connect = require(path);
    const first = connect(), second = connect();
    assert.equal(first, second); assert.equal(acquisitions, 1);
    ready(null, { release() { releases++; } });
    assert.equal(await first, pool); assert.equal(await second, pool); assert.equal(releases, 1);
    await connect.closePool();
  } finally {
    mysql.createPool = originalCreatePool;
    if (previous) require.cache[path] = previous; else delete require.cache[path];
  }
});
test('report filters enforce branch ownership, real dates and day/full-day versus night', () => {
  assert.deepEqual(reportFilters({ body: filters, user: actor }).shiftTypes, ['day', 'full_day']);
  assert.deepEqual(reportFilters({ body: { ...filters, orderStatus: 0 }, user: actor }).shiftTypes, ['night']);
  assert.deepEqual(reportFilters({ body: { ...filters, orderStatus: 'all' }, user: actor }).shiftTypes, ['day', 'full_day', 'night']);
  for (const change of [{ companyId: 2 }, { branchId: 3 }, { startDate: '2026-02-30' }, { startDate: '2026-12-13' }, { orderStatus: 7 }, { orderStatus: null }]) {
    assert.throws(() => reportFilters({ body: { ...filters, ...change }, user: actor }));
  }
  assert.equal(reportFilters({ body: { ...filters, branchId: 3 }, user: { ...actor, role: 1 } }).branchId, 3);
});
test('legacy worker response embeds eligible services using two queries regardless of worker count', async () => {
  const calls = [];
  const workers = Array.from({ length: 200 }, (_, id) => ({ id: id + 1, name: 'Worker ' + id }));
  const result = await invoke('models/hairdresser/get_hairdresser', 'getHairDressers', filters, async (sql, params) => {
    calls.push({ sql, params });
    return [calls.length === 1 ? workers : [{ workerId: 1, id: 98, hairStyleId: 98, hairStyleName: 'Washing', status: 1 }]];
  });
  assert.equal(result.status, 200); assert.equal(calls.length, 2);
  assert.equal(result.payload.hairDressers.length, 200);
  assert.equal(result.payload.hairDressers[0].hairDressing[0].hairStyleId, 98);
  assert.deepEqual(result.payload.hairDressers[199].hairDressing, []);
});
test('paged worker lists bind search, whitelist sort and omit expensive embedded services', async () => {
  const calls = [];
  const result = await invoke('models/hairdresser/get_hairdresser', 'getHairDressers', { ...filters, page: 2, pageSize: 10, search: "Mary' OR 1=1", sort: 'za', includeServices: false }, async (sql, params) => {
    calls.push({ sql, params }); return [calls.length === 1 ? [{ total: 24 }] : [{ id: 11, name: 'Mary' }]];
  });
  assert.equal(result.status, 200); assert.equal(calls.length, 2);
  assert.deepEqual(result.payload.pagination, { page: 2, pageSize: 10, total: 24, totalPages: 3 });
  assert.match(calls[1].sql, /ORDER BY name DESC,id ASC LIMIT \? OFFSET \?/);
  assert.equal(calls[1].sql.includes("Mary'"), false);
  assert.deepEqual(calls[1].params.slice(-2), [10, 10]);
  assert.equal('hairDressing' in result.payload.hairDressers[0], false);
  for (const change of [{ pageSize: 1000 }, { page: -1 }, { sort: 'id; DROP TABLE hairdresser' }, { branchId: 9 }]) {
    const rejected = await invoke('models/hairdresser/get_hairdresser', 'getHairDressers', { ...filters, pageSize: 10, ...change }, () => { throw Error('Must reject before querying'); });
    assert.ok([400, 403].includes(rejected.status));
  }
});
test('dashboard returns one aggregate row through one scoped query and propagates errors', async () => {
  let count = 0;
  const summary = { customers: 2, revenue: '40000', pay: '15000', office: '25000', expenses: '3000', staff: 4 };
  const result = await invoke('models/orders/dashboard_summary', 'dashboardSummary', filters, async (sql, params) => {
    count++; assert.equal(params.length, 12); assert.deepEqual(params[9], params[4]);
    assert.doesNotMatch(sql, /order_service_prices/);
    assert.match(sql, /LEFT JOIN hairStyle hs ON hs\.id=o\.hairStyleId/);
    assert.match(sql, /COALESCE\(o\.service_amount,hs\.amount\)/);
    assert.match(sql, /expense_shift\.shift_type IN \(\?\)/);
    assert.equal(mysql.format(sql, params).includes('?'), false); return [[summary]];
  });
  assert.equal(count, 1); assert.equal(result.status, 200); assert.deepEqual(result.payload.summary, summary);
  const denied = await invoke('models/orders/dashboard_summary', 'dashboardSummary', { ...filters, companyId: 99 }, () => { throw Error('Must not query'); });
  assert.equal(denied.status, 403);
  const failed = await invoke('models/orders/dashboard_summary', 'dashboardSummary', filters, async () => { throw Error('test failure'); });
  assert.equal(failed.status, 500); assert.equal('summary' in failed.payload, false);
});
test('both report contracts retain expense-only days without inventing a worker', async () => {
  for (const [file, name] of [['get_all_order', 'getOrders'], ['get_all_order_by_range', 'getOrdersByRange']]) {
    const row = { orderLineId: null, overallTotalOfficeAmount: 0, overallTotalVishanga: 0, overallTotalCostOfHair: 0,
      overallTotalHairDresserAmount: 0, overallTotalAmountPaid: 0, actualExpenses: 3000, overallTotalExpenses: 3000, actualTotalProfit: -3000 };
    const result = await invoke('models/orders/' + file, name, filters, async (sql, params) => {
      assert.equal(params.length, 10); assert.deepEqual(params[5], params[2]);
      assert.equal(mysql.format(sql, params).includes('?'), false); return [[row]];
    });
    assert.equal(result.status, 200); assert.deepEqual(result.payload.orders, []); assert.equal(result.payload.actualExpenses ?? result.payload.overallTotalExpenses, 3000);
  }
  for (const sql of [queries.getOrders, queries.getOrdersByRange]) {
    assert.equal((sql.match(/\?/g) || []).length, 10);
    assert.doesNotMatch(sql, /DATE\(o.date\)/);
  }
});

test('financial reports count a customer once across services and normalize Tanzanian phone numbers', () => {
  const { mapReport } = require('../services/reportService');
  const rows = [
    { orderLineId: 1, customerPhone: '0712 345 678', serviceType: 'hairdressing', amount: '25000.10', hairDresserAmount: '9000' },
    { orderLineId: 2, customerPhone: '+255712345678', serviceType: 'washing', amount: '5000', hairDresserAmount: '2000' },
    { orderLineId: 3, customerPhone: '00255712345678', serviceType: 'kuchambua', amount: '5000', hairDresserAmount: '3000' },
    { orderLineId: 4, customerPhone: '', serviceType: 'washing', amount: '5000', hairDresserAmount: '2000' },
  ];
  const report = mapReport(rows);
  assert.equal(report.uniqueCustomers, 1);
  assert.deepEqual(report.serviceCategories.map(category => [
    category.uniqueCustomers, category.revenue, category.payroll,
  ]), [[1, 25000.10, 9000], [1, 10000, 4000], [1, 5000, 3000]]);
  assert.equal(JSON.stringify(report).includes('712345678'), false);
});

test('customer pagination groups receipt visits before searching and paging', async () => {
  const calls = [];
  const result = await invoke('models/authentication/get_customers', 'getCustomers', { ...filters, page: 2, pageSize: 10, date: '2026-12-12', search: 'washing', sort: 'amount:desc' }, async (sql, params) => {
    calls.push({ sql, params });
    return [calls.length === 1 ? [{ total: 12 }] : [{ receiptId: 22, orderName: 'Mary', hairStyleAmount: '35000', hairStyleName: 'Braids, Washing' }]];
  });
  assert.equal(result.status, 200); assert.equal(calls.length, 2);
  assert.equal(result.payload.pagination.total, 12); assert.equal(result.payload.customers.length, 1);
  assert.match(calls[1].sql, /GROUP BY COALESCE\(o.order_id,-o.id\).*HAVING/s);
  assert.match(calls[1].sql, /ORDER BY hairStyleAmount DESC,receiptId DESC LIMIT \? OFFSET \?/);
  assert.deepEqual(calls[1].params.slice(-2), [10,10]);
  assert.equal(calls[1].params[2], '2026-12-12');
  assert.equal(calls[1].sql.includes('washing'), false);
  const legacy = await invoke('models/authentication/get_customers', 'getCustomers', filters, async () => [[{ orderName: 'Legacy visit' }]]);
  assert.equal(legacy.status, 200); assert.equal(legacy.payload.customers[0].orderName, 'Legacy visit');
  assert.equal('pagination' in legacy.payload, false);
  for (const change of [{ pageSize: 101 }, { sort: 'date;DROP TABLE orders' }, { date: '2026-02-30' }, { branchId: 3 }]) {
    const rejected = await invoke('models/authentication/get_customers', 'getCustomers', { ...filters, pageSize: 10, ...change }, async () => { throw Error('Must reject before querying'); });
    assert.ok([400,403].includes(rejected.status));
  }
});

test('expense aliases share one scoped query and preserve mobile/admin response keys',async()=>{
 for(const [file,name] of [['models/expenses/get_expenses','getExpenses'],['models/orders/get_expense_type','getExpensesType']]){
  let queries=0;const result=await invoke(file,name,filters,async(sql,params)=>{queries++;assert.deepEqual(params,[1]);return [[{id:5,name:'Rent'}]];});
  assert.equal(result.status,200);assert.equal(queries,1);assert.deepEqual(result.payload.expenses,result.payload.data);
  assert.equal((await invoke(file,name,{companyId:2},async()=>{throw Error('Must not query');})).status,403);
 }
});
test('permission submenus are fetched in one batch for repeated menus',async()=>{
 let count=0;const result=await invoke('models/permissions/get_permission','getPermissions',{id:2},async(sql,params)=>{
  count++;return [count===1?[{id:1,menuId:7},{id:2,menuId:7}]:[{id:1,menuId:7,name:'Services',url:'/hairstyle',crud:2}]];
 });
 assert.equal(result.status,200);assert.equal(count,2);assert.equal(result.payload.contents.length,2);
 assert.deepEqual(result.payload.contents[0].submenu,result.payload.contents[1].submenu);
});
test('shared report mapping preserves compatibility, zero totals and distinct worker IDs',()=>{
 const {mapReport}=require('../services/reportService');
 const rows=[1,4].map((id)=>({orderLineId:id,hairDresserId:id,hairDresserName:'Mary',overallTotalOfficeAmount:0,actualExpenses:3000,overallTotalAmountPaid:5000}));
 const daily=mapReport(rows,'daily'),range=mapReport(rows,'range');
 assert.equal(daily.overallTotalExpenses,3000);assert.equal(range.actualExpenses,3000);
 assert.equal(daily.actualTotalProfit,-3000);assert.equal(range.orders.length,2);
 assert.equal(daily.orders[0].orderNames[0].orderLineId,1);assert.equal(range.orders[0].orders[0].orderLineId,1);
});

test('purchase detail lookups are batched and fully complete before responding',async()=>{
 let calls=0;const result=await invoke('models/purchase/get_purchase','getPurchase',{companyId:1,supplierId:2},async()=>{
  calls++;return [calls===1?Array.from({length:100},(_,id)=>({id,branchId:1,inventoryId:3})):calls===2?[{id:1,name:'Branch'}]:[{id:3,name:'Stock'}]];
 });
 assert.equal(result.status,200);assert.equal(calls,3);assert.equal(result.payload.orders.length,100);
 assert.ok(result.payload.orders.every(row=>row.branchDetails.name==='Branch'&&row.inventoryDetails.name==='Stock'));
});
