const { workerRoleSql } = require('../../services/workerRoles');
const { timedQuery } = require('../../database/timed_query');
const connectionPoolWithRetry = require('../../database/db_connection');
const { branchScope, badRequest } = require('../../services/requestFilters');

async function getHairDressers(req, res) {
  try {
    const { companyId, branchId } = branchScope(req);
    const paged = req.body.pageSize != null;
    const page = Number(req.body.page ?? 1), pageSize = Number(req.body.pageSize ?? 25);
    if (paged && (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)) {
      badRequest('Page size must be between 1 and 100.');
    }
    const search = String(req.body.search ?? '').trim().slice(0, 100);
    const sortOptions = { az: 'name ASC,id ASC', za: 'name DESC,id ASC', newest: 'registered_at DESC,id DESC', oldest: 'registered_at ASC,id ASC' };
    const sort = Object.hasOwn(sortOptions, req.body.sort ?? 'az') ? sortOptions[req.body.sort ?? 'az'] : null;
    if (!sort) badRequest('Invalid worker ordering.');
    const rawPool = (await connectionPoolWithRetry()).promise();
    const query = (sql, params) => timedQuery(rawPool, sql, params, 'worker_list');
    let where = 'companyId=? AND branchId=?';
    const params = [companyId, branchId];
    if (search) {
      where += ' AND (LOCATE(?,name)>0 OR LOCATE(?,worker_role)>0)';
      params.push(search, search);
    }
    let total;
    if (paged) {
      const [[count]] = await query('SELECT COUNT(*) AS total FROM hairdresser WHERE ' + where, params);
      total = Number(count.total);
    }
    const [workers] = await query('SELECT * FROM hairdresser WHERE ' + where + ' ORDER BY ' + sort + (paged ? ' LIMIT ? OFFSET ?' : ''),
      paged ? [...params, pageSize, (page - 1) * pageSize] : params);
    // Preserve the legacy shape. New list clients opt out of embedded service lists.
    if (req.body.includeServices !== false && workers.length) {
      const [services] = await query(`SELECT w.id AS workerId,s.id,s.id AS hairStyleId,s.name AS hairStyleName,1 AS status
        FROM hairdresser w JOIN hairStyle s ON s.companyId=w.companyId AND s.branchId=w.branchId
        WHERE w.id IN (?) AND w.worker_role=${workerRoleSql()}
        ORDER BY s.name,s.id`, [workers.map(worker => worker.id)]);
      const byWorker = new Map();
      for (const { workerId, ...service } of services) {
        if (!byWorker.has(workerId)) byWorker.set(workerId, []);
        byWorker.get(workerId).push(service);
      }
      for (const worker of workers) worker.hairDressing = byWorker.get(worker.id) || [];
    }
    res.status(200).json({ message: 'Taarifa zimepatikana', hairDressers: workers,
      ...(paged ? { pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } } : {}) });
  } catch (error) {
    if (!error.status) console.error('Worker list failed:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load workers.' });
  }
}
module.exports = { getHairDressers };
