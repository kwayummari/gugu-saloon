const { body, validationResult } = require('express-validator');
const connectionPoolWithRetry = require('../../database/db_connection');
const { normalizeWorkerRole } = require('../../services/workerRoles');
const validateWorker = [body('name').trim().isLength({ min: 1, max: 50 }).withMessage('Worker name is required (maximum 50 characters).')];
function handler(editing) {
  return async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg });
    let connection;
    try {
      const pool = (await connectionPoolWithRetry()).promise();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const companyId = Number(req.user.companyId);
      if (req.body.companyId != null && Number(req.body.companyId) !== companyId) throw Object.assign(new Error('Invalid company.'), { status: 403 });
      let branch = Number(req.body.branch), id = Number(req.body.id), existing;
      if (editing) {
        const [rows] = await connection.query('SELECT * FROM hairdresser WHERE id=? AND companyId=? FOR UPDATE', [id, companyId]);
        existing = rows[0];
        if (!existing) throw Object.assign(new Error('Worker not found.'), { status: 404 });
        branch = Number(existing.branchId);
      }
      if (!Number.isSafeInteger(branch) || branch < 1 || (Number(req.user.role) !== 1 && branch !== Number(req.user.branch))) throw Object.assign(new Error('Invalid worker branch.'), { status: 403 });
      const [branches] = await connection.query('SELECT id FROM branch WHERE id=? AND companyId=?', [branch, companyId]);
      if (!branches.length) throw Object.assign(new Error('Branch not found.'), { status: 404 });
      const workerRole = normalizeWorkerRole(req.body.workerRole, existing?.worker_role || 'hairdresser');
      const [duplicates] = await connection.query('SELECT id FROM hairdresser WHERE companyId=? AND branchId=? AND name=? AND id<>?', [companyId, branch, req.body.name, editing ? id : 0]);
      if (duplicates.length) throw Object.assign(new Error('A worker with this name already exists at this branch.'), { status: 409 });
      if (editing) {
        await connection.query('UPDATE hairdresser SET name=?, worker_role=? WHERE id=? AND companyId=?', [req.body.name, workerRole, id, companyId]);
      } else {
        const [created] = await connection.query('INSERT INTO hairdresser (name, branchId, companyId, worker_role) VALUES (?,?,?,?)', [req.body.name, branch, companyId, workerRole]);
        id = created.insertId;
      }
      await connection.commit();
      return res.status(200).json({ message: editing ? 'Worker updated successfully' : 'Worker registered successfully', workerId: id, workerRole });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Worker registration failed:', error.message);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to save worker.' });
    } finally { if (connection) connection.release(); }
  };
}
module.exports = { validateWorker, registerWorker: handler(false), editWorker: handler(true) };
