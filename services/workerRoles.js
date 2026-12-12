const WORKER_ROLES = ['hairdresser', 'washer', 'mchambuzi'];
const ROLE_SERVICE_TYPES = { hairdresser: 'hairdressing', washer: 'washing', mchambuzi: 'kuchambua' };
function normalizeWorkerRole(value, fallback = 'hairdresser') {
  const role = value === undefined ? fallback : value;
  if (!WORKER_ROLES.includes(role)) {
    const error = new Error('Choose exactly one worker role: Hairdresser, Washer or Mchambuzi.');
    error.status = 400;
    throw error;
  }
  return role;
}
function workerRoleSql(column = 's.service_type') {
  if (!/^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(column)) throw new Error('Invalid internal SQL column');
  const cases = Object.entries(ROLE_SERVICE_TYPES).map(([role, type]) => "WHEN '" + type + "' THEN '" + role + "'").join(' ');
  return 'CASE ' + column + ' ' + cases + ' ELSE NULL END';
}
module.exports = { WORKER_ROLES, ROLE_SERVICE_TYPES, normalizeWorkerRole, workerRoleSql };
