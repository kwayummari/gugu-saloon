const connectionPoolWithRetry = require('../../database/db_connection');
const { timedQuery } = require('../../database/timed_query');
const { companyScope } = require('../../services/requestFilters');
const queries = require('../../database/queries');
async function expenseTypes(req, res) {
  try {
    const companyId = companyScope(req);
    const pool = (await connectionPoolWithRetry()).promise();
    const [rows] = await timedQuery(pool, queries.getExpenses, [companyId], 'expense_types');
    // Both envelopes remain available to admin and older mobile builds.
    res.status(200).json({ message: 'Expense types fetched successfully', expenses: rows, data: rows });
  } catch (error) {
    if (!error.status) console.error('Expense types failed:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load expense types.' });
  }
}
module.exports = { expenseTypes };
