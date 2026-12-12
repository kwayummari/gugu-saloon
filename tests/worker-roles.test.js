const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWorkerRole, ROLE_SERVICE_TYPES } = require('../services/workerRoles');
test('each worker has exactly one recognized role with the correct service category', () => {
  assert.equal(normalizeWorkerRole(undefined), 'hairdresser');
  assert.equal(normalizeWorkerRole(undefined, 'washer'), 'washer');
  for (const role of ['hairdresser', 'washer', 'mchambuzi']) assert.equal(normalizeWorkerRole(role), role);
  assert.deepEqual(ROLE_SERVICE_TYPES, { hairdresser: 'hairdressing', washer: 'washing', mchambuzi: 'kuchambua' });
  for (const input of [[], ['hairdresser', 'washer'], 'hairdresser,washer', '', null, 'manager', 'washing']) {
    assert.throws(() => normalizeWorkerRole(input), error => error.status === 400);
  }
});
