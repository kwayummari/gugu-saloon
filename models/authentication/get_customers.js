const { timedQuery } = require('../../database/timed_query');
const connectionPoolWithRetry = require('../../database/db_connection');
const queries = require('../../database/queries');

const { branchScope, badRequest } = require('../../services/requestFilters');
const getCustomers = async (req, res) => {
  try {
    const { companyId, branchId } = branchScope(req);
    const connectionPool = await connectionPoolWithRetry();
    if (req.body.pageSize != null) {
      const rawPool = connectionPool.promise();
      const pool = { query: (sql, params) => timedQuery(rawPool, sql, params, 'customer_list') };
      const page = Number(req.body.page ?? 1), pageSize = Number(req.body.pageSize);
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) badRequest('Page size must be between 1 and 100.');
      const sortOptions = { '': 'date DESC,receiptId DESC', 'name:asc': 'orderName ASC,receiptId DESC', 'name:desc': 'orderName DESC,receiptId DESC',
        'phone:asc': 'phone ASC,receiptId DESC', 'phone:desc': 'phone DESC,receiptId DESC',
        'style:asc': 'hairStyleName ASC,receiptId DESC', 'style:desc': 'hairStyleName DESC,receiptId DESC',
        'date:asc': 'date ASC,receiptId ASC', 'date:desc': 'date DESC,receiptId DESC',
        'amount:asc': 'hairStyleAmount ASC,receiptId DESC', 'amount:desc': 'hairStyleAmount DESC,receiptId DESC' };
      const sort = Object.hasOwn(sortOptions,req.body.sort ?? '') ? sortOptions[req.body.sort ?? ''] : null;
      if (!sort) badRequest('Invalid customer ordering.');
      const params = [companyId, branchId];
      let where = "o.service_status='completed' AND o.companyId=? AND o.branchId=?";
      if (req.body.date) {
        const date = req.body.date;
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) badRequest('Choose a valid date.');
        where += ' AND o.date>=? AND o.date<DATE_ADD(?, INTERVAL 1 DAY)'; params.push(date,date);
      }
      let base = `SELECT MIN(o.id) AS receiptId,MIN(o.name) AS orderName,MIN(o.date) AS date,MIN(o.phone) AS phone,
        GROUP_CONCAT(p.name ORDER BY o.id SEPARATOR ', ') AS hairStyleName,SUM(p.amount) AS hairStyleAmount,MIN(o.receiptNumber) AS receiptNumber
        FROM orders o JOIN order_service_prices p ON p.order_line_id=o.id WHERE ${where} GROUP BY COALESCE(o.order_id,-o.id)`;
      const search = String(req.body.search ?? '').trim().slice(0,100);
      if (search) {
        base += ' HAVING LOCATE(?,orderName)>0 OR LOCATE(?,phone)>0 OR LOCATE(?,hairStyleName)>0 OR LOCATE(?,CAST(hairStyleAmount AS CHAR))>0 OR LOCATE(?,CAST(date AS CHAR))>0';
        params.push(search,search,search,search,search);
      }
      const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM (${base}) visits`, params);
      const [customers] = await pool.query(base + ' ORDER BY ' + sort + ' LIMIT ? OFFSET ?', [...params,pageSize,(page-1)*pageSize]);
      const total = Number(count.total);
      return res.status(200).json({ message: 'Customers fetched successfully', customers, pagination: { page,pageSize,total,totalPages:Math.ceil(total/pageSize) } });
    }
    const [customers] = await timedQuery(connectionPool.promise(),queries.getAllCustomers,[companyId,branchId],'customer_list_legacy');
    return res.status(200).json({message:'Customers fetched successfully',customers});
  } catch (err) {
    if (!err.status) console.error('Customer list failed:', err.message);
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Internal Server Error' });
  }
};

module.exports = {
  getCustomers,
};
