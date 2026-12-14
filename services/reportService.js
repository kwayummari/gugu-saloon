function customerKey(phone) {
  const digits = String(phone ?? '').replace(/[^0-9]/g, '');
  if (/^0\d{9}$/.test(digits)) return '255' + digits.slice(1);
  if (/^00255\d{9}$/.test(digits)) return digits.slice(2);
  return /^\d{9,15}$/.test(digits) ? digits : null;
}

function mapReport(rows, mode = 'range') {
  const first = rows[0] || {};
  const fields = ['overallTotalOfficeAmount', 'overallTotalVishanga', 'overallTotalCostOfHair',
    'overallTotalHairDresserAmount', 'overallTotalAmountPaid'];
  const totals = Object.fromEntries(fields.map(key => [key, first[key] ?? 0]));
  const expenses = first.actualExpenses ?? first.overallTotalExpenses ?? 0;
  const workers = new Map();
  const customers = new Set();
  const services = new Map();
  const categories = new Map(['hairdressing', 'washing', 'kuchambua'].map(type => [
    type, { customers: new Set(), revenueCents: 0, payrollCents: 0 },
  ]));
  const linesKey = mode === 'daily' ? 'orderNames' : 'orders';
  for (const row of rows) {
    if (row.orderLineId == null) continue;
    const customer = customerKey(row.customerPhone);
    if (customer) customers.add(customer);
    const type = categories.has(row.serviceType) ? row.serviceType : 'unclassified';
    if (!categories.has(type)) categories.set(type, { customers: new Set(), revenueCents: 0, payrollCents: 0 });
    const category = categories.get(type);
    if (customer) category.customers.add(customer);
    const revenueCents = Math.round(Number(row.amount ?? 0) * 100);
    category.revenueCents += revenueCents;
    category.payrollCents += Math.round(Number(row.hairDresserAmount ?? 0) * 100);
    const serviceName = row.serviceName || 'Unknown service';
    const serviceKey = JSON.stringify([type, row.serviceId ?? null, serviceName]);
    if (!services.has(serviceKey)) services.set(serviceKey, { serviceType: type, serviceName, revenueCents: 0, customers: new Set() });
    const service = services.get(serviceKey);
    service.revenueCents += revenueCents;
    if (customer) service.customers.add(customer);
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
    uniqueCustomers: customers.size,
    serviceRevenue: [...services.values()]
      .sort((left, right) => right.revenueCents - left.revenueCents || left.serviceName.localeCompare(right.serviceName))
      .map(({ serviceType, serviceName, revenueCents, customers }) => ({
        serviceType, serviceName, revenue: revenueCents / 100, uniqueCustomers: customers.size,
      })),
    serviceCategories: [...categories].map(([serviceType, category]) => ({
      serviceType, uniqueCustomers: category.customers.size,
      revenue: category.revenueCents / 100, payroll: category.payrollCents / 100,
    })),
    orders: [...workers.values()] };
}
module.exports = { mapReport };
