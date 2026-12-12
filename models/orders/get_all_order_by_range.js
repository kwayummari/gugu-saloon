const connectionPoolWithRetry = require('../../database/db_connection');
const queries = require('../../database/queries');

const getOrdersByRange = async (req, res) => {
  try {
    const { startDate, endDate, companyId, branchId, orderStatus } = req.body;
    console.log(req.body);

    // Ensure startDate and endDate are provided
    if (!startDate || !endDate) {
      return res.status(400).json({ message: 'Start date and end date are required.' });
    }

    // Using the promise API from mysql2
    const connectionPool = await connectionPoolWithRetry();

    // Day tab also includes 'full_day' shifts (branches without a day/night split);
    // Night tab only matches real night shifts.
    const shiftTypes = Number(orderStatus) === 1 ? ['day', 'full_day'] : ['night'];

    // Replace the callback query with a promise-based query
    const [results] = await connectionPool.promise().query(
      queries.getOrdersByRange,
      [
        companyId, branchId, shiftTypes, startDate, endDate, // For HairDresserAggregates
        companyId, branchId, shiftTypes, startDate, endDate, // For OrderDetails
        companyId, branchId, shiftTypes, startDate, endDate, // For TotalOfficeAmount
        companyId, branchId, startDate, endDate // For ExpensesTotal (no status column in expenses table)
      ]
    );

    if (results.length === 0) {
      return res.status(200).json({
        message: 'No orders found for the selected range',
        orders: [],
        overallTotalOfficeAmount: 0,
        overallTotalVishanga: 0,
        overallTotalCostOfHair: 0,
        overallTotalHairDresserAmount: 0,
        overallTotalAmountPaid: 0,
        actualExpenses: 0,
      });
    }

    let overallTotalOfficeAmount = 0;
    let overallTotalVishanga = 0;
    let overallTotalCostOfHair = 0;
    let overallTotalHairDresserAmount = 0;
    let actualExpenses = 0;
    let overallTotalAmountPaid = 0;
    const hairDresserDict = {};

    results.forEach(row => {
      if (overallTotalOfficeAmount === 0) {
        overallTotalOfficeAmount = row.overallTotalOfficeAmount;
        overallTotalVishanga = row.overallTotalVishanga;
        overallTotalCostOfHair = row.overallTotalCostOfHair;
        overallTotalHairDresserAmount = row.overallTotalHairDresserAmount;
        actualExpenses = row.actualExpenses;
        overallTotalAmountPaid = row.overallTotalAmountPaid;
      }
      if (!hairDresserDict[row.hairDresserId]) {
        hairDresserDict[row.hairDresserId] = {
          hairDresserName: row.hairDresserName,
            workerId: row.hairDresserId,
          totalHairDresserAmount: row.totalHairDresserAmount,
          totalOfficeAmount: row.totalOfficeAmount,
          overallTotalAmountPaid: row.overallTotalAmountPaid,
          orders: []
        };
      }
      hairDresserDict[row.hairDresserId].orders.push({
        name: row.orderName,
          orderLineId: row.orderLineId,
          serviceType: row.serviceType,
          serviceName: row.serviceName,
        date: row.orderDate,
        receiptNumber: row.receiptNumber,
        description: row.description,
        costOfHair: row.costOfHair,
        vishanga: row.vishanga,
        hairDresserAmount: row.hairDresserAmount,
        officeAmount: row.officeAmount
      });
    });

    const orders = Object.values(hairDresserDict);
    res.status(200).json({
      message: 'Orders fetched successfully',
      overallTotalOfficeAmount,
      overallTotalVishanga,
      overallTotalCostOfHair,
      overallTotalHairDresserAmount,
      overallTotalAmountPaid,
      actualExpenses,
      orders
    });
  } catch (err) {
    console.error('Error initializing connection:', err);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
};

module.exports = {
  getOrdersByRange,
};