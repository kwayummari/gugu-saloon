const connectionPoolWithRetry = require('../../database/db_connection');
const queries = require('../../database/queries');
async function getHairDressersById(req, res) {
  try {
    const pool = (await connectionPoolWithRetry()).promise();
    const [rows] = await pool.query(queries.getHairDresserById, [req.body.styleId, req.user.companyId, req.user.branch]);
    res.status(200).json({ message: 'Eligible workers fetched successfully', hairDresser: rows });
  } catch (error) {
    console.error('Worker lookup failed:', error.message);
    res.status(500).json({ message: 'Unable to load eligible workers.' });
  }
}
module.exports = { getHairDressersById };
