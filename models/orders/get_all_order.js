const { reportHandler } = require('./report');
module.exports = { getOrders: reportHandler('daily') };
