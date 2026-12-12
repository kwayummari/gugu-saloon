const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, summarize } = require('../scripts/correct-payroll-categories');
const base = ['--company', '1', '--branch', '2', '--date', '2026-12-12', '--service', '98:washing', '--service', '159:kuchambua'];

test('correction defaults to dry run and requires scope and a reviewed count before applying', () => {
  const options = parseArgs(base);
  assert.equal(options.apply, false);
  assert.equal(options.company, 1);
  assert.equal(options.branch, 2);
  assert.deepEqual([...options.services], [[98, 'washing'], [159, 'kuchambua']]);
  assert.throws(() => parseArgs([...base, '--apply']), /expected-count/);
  assert.equal(parseArgs([...base, '--expected-count', '24', '--apply']).expectedCount, 24);
  for (const args of [[], [...base, '--date', '2026-12-13'], [...base, '--service', '98:washing'], [...base, '--expected-count', '-1'], [...base, '--unknown', '1']]) assert.throws(() => parseArgs(args));
  assert.throws(() => parseArgs(base.map(value => value === '2026-12-12' ? '2026-02-30' : value)));
});

test('correction summarizes exact worker pay without modifying order fields', () => {
  const rows = [{ id: 1, hairStyleId: 98, service_type: 'hairdressing', _pay: '2000.10' },
    { id: 2, hairStyleId: 98, service_type: null, _pay: '2000.20' },
    { id: 3, hairStyleId: 159, service_type: 'hairdressing', _pay: '3000.00' }];
  const before = JSON.stringify(rows);
  assert.deepEqual(summarize(rows, parseArgs(base).services), {
    washing: { lines: 2, workerPay: '4000.30' }, kuchambua: { lines: 1, workerPay: '3000.00' },
  });
  assert.equal(JSON.stringify(rows), before);
  assert.throws(() => summarize([{ hairStyleId: 98, service_type: 'washing', _pay: '2000' }], parseArgs(base).services));
});
