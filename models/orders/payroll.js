const connect = require('../../database/db_connection');
const { branchScope, badRequest } = require('../../services/requestFilters');
const { businessDate, cents, SERVICE_TYPES } = require('../../services/orderService');
const { ROLE_SERVICE_TYPES } = require('../../services/workerRoles');
const { reconcile, lockPayrollDay, requireOpen, workerServices } = require('../../services/payrollReconciliation');

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) badRequest('Choose a valid business date.');
  return value;
}
function filters(req) {
  const scope = branchScope(req);
  const { date, startDate, endDate, serviceType, shift, workerId } = req.body;
  const start = dateValue(startDate ?? date ?? businessDate());
  const end = dateValue(endDate ?? date ?? start);
  if (start > end || Date.parse(end) - Date.parse(start) > 366 * 86400000) badRequest('Choose a range of up to one year.');
  if (serviceType && !SERVICE_TYPES.includes(serviceType)) badRequest('Invalid service category.');
  if (shift && !['day','night','full_day'].includes(shift)) badRequest('Invalid shift.');
  if (workerId && (!Number.isSafeInteger(Number(workerId)) || Number(workerId)<1)) badRequest('Invalid worker.');
  const offset = Number(req.body.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset<0) badRequest('Invalid issue offset.');
  return { ...scope, startDate:start, endDate:end, serviceType, shift, workerId:Number(workerId)||null, offset,
    includeMatched:req.body.includeMatched===true };
}
function endpoint(handler) {
  return async (req,res) => {
    let db;
    try {
      const scope = filters(req);
      db = await (await connect()).promise().getConnection();
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await db.beginTransaction();
      const data = await handler(db,scope,req);
      await db.commit();
      res.status(200).json(data);
    } catch (error) {
      if (db) await db.rollback();
      if (!error.status) console.error('Payroll reconciliation:',error.code ?? error.message);
      res.status(error.status || 500).json({message:error.status ? error.message : 'Unable to process payroll.'});
    } finally { db?.release(); }
  };
}
const payroll = endpoint(async (db,scope,req) => {
  const serviceType = scope.serviceType || (req.body.startDate ? undefined : 'hairdressing');
  const { payroll, ...reconciliation } = await reconcile(db,{...scope,serviceType});
  const [days] = await db.query(`SELECT DATE_FORMAT(business_date,'%Y-%m-%d') AS date,status FROM payroll_days
    WHERE company_id=? AND branch_id=? AND business_date BETWEEN ? AND ? ORDER BY business_date`,
  [scope.companyId,scope.branchId,scope.startDate,scope.endDate]);
  return {message:'Payroll fetched successfully',serviceType,payroll,reconciliation,days};
});
const details = endpoint(async (db, scope) => {
  if (!scope.workerId || !scope.serviceType) badRequest('Choose a worker and service category.');
  return workerServices(db, scope);
});
function adminDay(scope,req) {
  if (Number(req.user.role)!==1 || !Number.isSafeInteger(Number(req.user.id))) badRequest('Payroll administration is restricted.',403);
  if (!req.body.date || scope.startDate!==scope.endDate || scope.startDate!==req.body.date) badRequest('Choose one business date.');
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length>500) badRequest('Enter a reason of up to 500 characters.');
  return reason;
}
async function audit(db,scope,req,action,lineId,reason,before,after) {
  await db.query(`INSERT INTO payroll_audit
    (company_id,branch_id,business_date,actor_id,action,service_line_id,reason,before_state,after_state)
    VALUES (?,?,?,?,?,?,?,?,?)`,
  [scope.companyId,scope.branchId,scope.startDate,req.user.id,action,lineId,reason,JSON.stringify(before),JSON.stringify(after)]);
}

const transition = endpoint(async (db,scope,req) => {
  const reason = adminDay(scope,req);
  const { action } = req.body;
  const { companyId,branchId,startDate } = scope;
  const before = await lockPayrollDay(db,companyId,branchId,startDate);
  const allowed = { approve:['open','approved'], reopen:['approved','open'], pay:['approved','paid'] };
  if (!Object.hasOwn(allowed,action) || allowed[action][0] !== before) badRequest('Payroll cannot make that transition.',409);
  if (action==='approve') {
    if (startDate>=businessDate()) badRequest('Approve payroll after the business day closes.',409);
    const preview = await reconcile(db,{ companyId,branchId,startDate,endDate:startDate },{includeDetails:false});
    if (preview.status!=='matched' || !Number(preview.metrics.payrollServiceCount)) badRequest('Resolve discrepancies and record eligible services before approval.',409);
  }
  const status = allowed[action][1];
  await db.query('UPDATE payroll_days SET status=? WHERE company_id=? AND branch_id=? AND business_date=?',[status,companyId,branchId,startDate]);
  await audit(db,scope,req,action,null,reason,{status:before},{status});
  return {status};
});

const correctService = endpoint(async (db,scope,req) => {
  const reason = adminDay(scope,req);
  const { companyId,branchId,startDate } = scope;
  const { serviceLineId, workerId, workerAmount, serviceType, serviceStatus } = req.body;
  if (!Number.isSafeInteger(Number(serviceLineId)) || Number(serviceLineId)<1) badRequest('Choose a service line.');
  requireOpen(await lockPayrollDay(db,companyId,branchId,startDate));
  const [[line]] = await db.query(`SELECT id,hairDresserId,worker_name,worker_amount,service_type,service_status FROM orders
    WHERE id=? AND companyId=? AND branchId=? AND date>=? AND date<DATE_ADD(?, INTERVAL 1 DAY) FOR UPDATE`,
  [serviceLineId,companyId,branchId,startDate,startDate]);
  if (!line) badRequest('Service line not found.',404);
  const next = {...line};
  if (serviceStatus !== undefined) {
    if (!['completed','cancelled','refunded','deleted'].includes(serviceStatus)) badRequest('Invalid service status.');
    next.service_status=serviceStatus;
  }
  if (workerId!==undefined || serviceType!==undefined || workerAmount!==undefined) {
    if (!SERVICE_TYPES.includes(serviceType) || !Number.isSafeInteger(Number(workerId)) || Number(workerId)<1 || workerAmount==null) badRequest('Verify the worker, service category and payable amount together.');
    const [[worker]]=await db.query('SELECT name,worker_role FROM hairdresser WHERE id=? AND companyId=? AND branchId=? FOR UPDATE',[workerId,companyId,branchId]);
    if (!worker || ROLE_SERVICE_TYPES[worker.worker_role]!==serviceType) badRequest('Worker role or branch does not match.');
    next.hairDresserId=workerId;
    next.worker_name=worker.name;
    next.worker_amount=(cents(workerAmount)/100).toFixed(2);
    next.service_type=serviceType;
  } else if (serviceStatus===undefined) badRequest('Choose a correction.');
  await db.query('UPDATE orders SET hairDresserId=?,worker_name=?,worker_amount=?,service_type=?,service_status=? WHERE id=?',
  [next.hairDresserId,next.worker_name,next.worker_amount,next.service_type,next.service_status,line.id]);
  await audit(db,scope,req,'correct_service',line.id,reason,line,next);
  return {serviceLineId:line.id,status:next.service_status};
});
module.exports = { payroll, transition, correctService, details };
