function mapReport(rows, mode = 'range') {
  const first = rows[0] || {};
  const fields = ['overallTotalOfficeAmount', 'overallTotalVishanga', 'overallTotalCostOfHair',
    'overallTotalHairDresserAmount', 'overallTotalAmountPaid'];
  const totals = Object.fromEntries(fields.map(key => [key, first[key] ?? 0]));
  const expenses = first.actualExpenses ?? first.overallTotalExpenses ?? 0;
  const workers = new Map();
  const linesKey = mode === 'daily' ? 'orderNames' : 'orders';
  for (const row of rows) {
    if (row.orderLineId == null) continue;
    if (!workers.has(row.hairDresserId)) workers.set(row.hairDresserId, {
      workerId: row.hairDresserId, hairDresserName: row.hairDresserName,
      totalHairDresserAmount: row.totalHairDresserAmount, totalOfficeAmount: row.totalOfficeAmount,
      overallTotalAmountPaid: totals.overallTotalAmountPaid, [linesKey]: [],
    });
    workers.get(row.hairDresserId)[linesKey].push({
      name: row.orderName, orderLineId: row.orderLineId, serviceType: row.serviceType,
      serviceName: row.serviceName, hairstyleName: row.hairstyleName, date: row.orderDate,
      description: row.description, costOfHair: row.costOfHair, vishanga: row.vishanga,
      hairDresserAmount: row.hairDresserAmount, officeAmount: row.officeAmount, receiptNumber: row.receiptNumber,
    });
  }
  return { message: 'Orders fetched successfully', ...totals, actualExpenses: expenses,
    overallTotalExpenses: expenses, actualTotalProfit: first.actualTotalProfit ?? Number(totals.overallTotalOfficeAmount) - Number(expenses),
    orders: [...workers.values()] };
}
module.exports = { mapReport };
