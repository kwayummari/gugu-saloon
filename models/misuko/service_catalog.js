const { body, validationResult } = require('express-validator');
const connectionPoolWithRetry = require('../../database/db_connection');
const { SERVICE_TYPES, cents } = require('../../services/orderService');
const fields = ['amount', 'officeAmount', 'hairDresserAmount', 'costOfHair', 'vishanga', 'remainderAmount'];
const validateService = [
  body('name').trim().isLength({ min: 1, max: 50 }).withMessage('Service name is required (maximum 50 characters).'),
  body('serviceType').optional().isIn(SERVICE_TYPES).withMessage('Choose a valid service type.'),
  ...fields.map((field) => body(field).custom((value) => { cents(value); return true; })),
];
function handler(editing) {
  return async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg });
    const { name, description = '', branchId, id } = req.body;
    const companyId = Number(req.user.companyId);
    if (!Number.isSafeInteger(Number(branchId)) || Number(branchId) < 1 ||
      (req.body.companyId != null && Number(req.body.companyId) !== companyId)) return res.status(403).json({ message: 'Invalid company or branch.' });
    if (Number(req.body.hairDresserAmount) > Number(req.body.amount)) return res.status(400).json({ message: 'Worker pay cannot exceed the service price.' });
    let connection;
    try {
      const pool = (await connectionPoolWithRetry()).promise();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [branches] = await connection.query('SELECT id FROM branch WHERE id = ? AND companyId = ?', [branchId, companyId]);
      if (!branches.length) { const error = new Error('Branch not found.'); error.status = 404; throw error; }
      let serviceType = req.body.serviceType || 'hairdressing';
      if (editing) {
        const [existing] = await connection.query('SELECT * FROM hairStyle WHERE id = ? AND companyId = ? FOR UPDATE', [id, companyId]);
        if (!existing.length) { const error = new Error('Service not found.'); error.status = 404; throw error; }
        serviceType = req.body.serviceType || existing[0].service_type;
        if (Number(existing[0].branchId) !== Number(branchId)) {
          const error = new Error('Create a separate service for another branch instead of moving an existing service.'); error.status = 400; throw error;
        }
      }
      const values = [name, req.body.amount, description, req.body.officeAmount, req.body.hairDresserAmount,
        req.body.costOfHair, req.body.vishanga, req.body.remainderAmount, branchId, companyId, serviceType];
      let serviceId = id;
      if (editing) {
        await connection.query(`UPDATE hairStyle SET name=?, amount=?, description=?, officeAmount=?, hairDresserAmount=?,
          costOfHair=?, vishanga=?, remainderAmount=?, branchId=?, companyId=?, service_type=? WHERE id=? AND companyId=?`, [...values, id, companyId]);
      } else {
        const [duplicates] = await connection.query('SELECT id FROM hairStyle WHERE name = ? AND companyId = ? AND branchId = ?', [name, companyId, branchId]);
        if (duplicates.length) { const error = new Error('A service with this name already exists at this branch.'); error.status = 409; throw error; }
        const [result] = await connection.query(`INSERT INTO hairStyle
          (name, amount, description, officeAmount, hairDresserAmount, costOfHair, vishanga, remainderAmount, branchId, companyId, service_type)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, values);
        serviceId = result.insertId;
        // Match existing registration behavior: workers can be enabled/disabled per service in admin.
        await connection.query(`INSERT INTO hairDressing (hairStyleId, hairdresserId, status)
          SELECT ?, id, 1 FROM hairdresser WHERE companyId = ? AND branchId = ?`, [serviceId, companyId, branchId]);
      }
      await connection.commit();
      res.status(200).json({ message: editing ? 'Service updated successfully' : 'Service created successfully', serviceId });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Service settings failed:', error.message);
      res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to save service settings.' });
    } finally { if (connection) connection.release(); }
  };
}
module.exports = { validateService, registerService: handler(false), editService: handler(true) };
