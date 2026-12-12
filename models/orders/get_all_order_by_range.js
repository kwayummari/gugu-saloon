const { reportHandler } = require('./report');
module.exports = { getOrdersByRange: reportHandler('range') };
