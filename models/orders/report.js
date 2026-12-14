const connectionPoolWithRetry = require('../../database/db_connection');
const { timedQuery } = require('../../database/timed_query');
const { reportFilters } = require('../../services/requestFilters');
const { mapReport } = require('../../services/reportService');
const queries = require('../../database/queries');
function reportHandler(mode) {
  return async (req, res) => {
    try {
      const { companyId, branchId, shiftTypes, startDate, endDate } = reportFilters(req);
      const expenseShiftTypes = req.body.orderStatus === 'all' ? [...shiftTypes, 'unassigned'] : shiftTypes;
      const pool = (await connectionPoolWithRetry()).promise();
      const [rows] = await timedQuery(pool, queries.getOrders,
        [companyId, branchId, shiftTypes, startDate, endDate, expenseShiftTypes, companyId, branchId, startDate, endDate], mode + '_report');
      res.status(200).json(mapReport(rows, mode));
    } catch (error) {
      if (!error.status) console.error('Report failed:', error.message);
      res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load report.' });
    }
  };
}
module.exports = { reportHandler };
