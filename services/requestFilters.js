function badRequest(message, status = 400) {
  const error = new Error(message); error.status = status; throw error;
}
function branchScope(req) {
  const companyId = Number(req.body.companyId), branchId = Number(req.body.branchId);
  if (!Number.isSafeInteger(companyId) || companyId < 1 || !Number.isSafeInteger(branchId) || branchId < 1) badRequest('Choose a valid company and branch.');
  if (companyId !== Number(req.user.companyId) || (Number(req.user.role) !== 1 && branchId !== Number(req.user.branch))) badRequest('You cannot access this company or branch.', 403);
  return { companyId, branchId };
}
function companyScope(req) {
  const companyId = Number(req.body?.companyId ?? req.user.companyId);
  if (!Number.isSafeInteger(companyId) || companyId < 1) badRequest('Choose a valid company.');
  if (companyId !== Number(req.user.companyId)) badRequest('You cannot access this company.', 403);
  return companyId;
}
function reportFilters(req) {
  const scope = branchScope(req);
  const { startDate, endDate } = req.body;
  for (const value of [startDate, endDate]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) badRequest('Choose valid report dates.');
  }
  if (startDate > endDate) badRequest('Start date must not follow end date.');
  const { orderStatus } = req.body;
  if (![0, 1, '0', '1', 'all'].includes(orderStatus)) badRequest('Choose a valid shift.');
  const shiftTypes = orderStatus === 'all' ? ['day', 'full_day', 'night']
    : Number(orderStatus) === 1 ? ['day', 'full_day'] : ['night'];
  return { ...scope, startDate, endDate, shiftTypes };
}
module.exports = { branchScope, companyScope, reportFilters, badRequest };
