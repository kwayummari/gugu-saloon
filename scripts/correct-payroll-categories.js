// Run on the API host with its database environment. Dry run unless --apply is present.
const assert = require('node:assert/strict');
const { cents } = require('../services/orderService');

function parseArgs(args) {
  const options = { services: new Map(), apply: false };
  const keys = { '--company': 'company', '--branch': 'branch', '--date': 'date', '--expected-count': 'expectedCount' };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--apply') { options.apply = true; continue; }
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    if (flag === '--service') {
      const match = /^(\d+):(washing|kuchambua)$/.exec(value);
      if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1 || options.services.has(Number(match[1]))) {
        throw new Error('Each --service must be a distinct positive ID followed by :washing or :kuchambua.');
      }
      options.services.set(Number(match[1]), match[2]);
    } else if (keys[flag] && options[keys[flag]] === undefined) options[keys[flag]] = value;
    else throw new Error(`Unknown or duplicate option: ${flag}`);
  }
  for (const key of ['company', 'branch']) {
    if (!/^\d+$/.test(options[key] || '') || !Number.isSafeInteger(Number(options[key])) || Number(options[key]) < 1) throw new Error(`A positive --${key} is required.`);
    options[key] = Number(options[key]);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date || '') || Number.isNaN(Date.parse(options.date)) || new Date(options.date).toISOString().slice(0, 10) !== options.date) throw new Error('A valid --date YYYY-MM-DD is required.');
  if (!options.services.size) throw new Error('At least one --service is required.');
  if (options.expectedCount !== undefined) {
    if (!/^\d+$/.test(options.expectedCount) || !Number.isSafeInteger(Number(options.expectedCount))) throw new Error('Invalid --expected-count.');
    options.expectedCount = Number(options.expectedCount);
  }
  if (options.apply && options.expectedCount === undefined) throw new Error('--apply requires --expected-count from the reviewed dry run.');
  return options;
}

function summarize(rows, services) {
  const groups = {};
  for (const row of rows) {
    const type = services.get(Number(row.hairStyleId));
    if (!type || ![null, 'hairdressing'].includes(row.service_type)) throw new Error('Unexpected order category in correction plan.');
    const group = groups[type] ||= { lines: 0, workerPayCents: 0 };
    group.lines++;
    group.workerPayCents += cents(row._pay);
  }
  return Object.fromEntries(Object.entries(groups).map(([type, group]) => [type, {
    lines: group.lines, workerPay: (group.workerPayCents / 100).toFixed(2),
  }]));
}

async function run(options) {
  require('dotenv').config();
  for (const name of ['DB_HOST', 'DB_USER', 'DB_NAME']) if (!process.env[name]) throw new Error(`${name} is required; run this command on the configured API host.`);
  const connection = await require('mysql2/promise').createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME,
    dateStrings: true,
  });
  try {
    await connection.beginTransaction();
    const ids = [...options.services.keys()];
    const placeholders = ids.map(() => '?').join(',');
    const [catalog] = await connection.query(`SELECT id, service_type FROM hairStyle WHERE companyId=? AND branchId=? AND id IN (${placeholders})${options.apply ? ' FOR UPDATE' : ''}`, [options.company, options.branch, ...ids]);
    if (catalog.length !== ids.length || catalog.some(service => service.service_type !== options.services.get(Number(service.id)))) {
      throw new Error('Catalog services must belong to this company/branch and already have the approved target categories.');
    }
    const [rows] = await connection.query(`SELECT o.*, p.hairDresserAmount AS _pay FROM orders o
      JOIN order_service_prices p ON p.order_line_id=o.id
      WHERE o.companyId=? AND o.branchId=? AND o.date=? AND o.hairStyleId IN (${placeholders})
      AND (o.service_type IS NULL OR o.service_type='hairdressing') ORDER BY o.id${options.apply ? ' FOR UPDATE' : ''}`,
    [options.company, options.branch, options.date, ...ids]);
    const report = { mode: options.apply ? 'apply' : 'dry-run', company: options.company, branch: options.branch,
      date: options.date, lines: rows.length, categories: summarize(rows, options.services) };
    if (options.expectedCount !== undefined && rows.length !== options.expectedCount) throw new Error(`Expected ${options.expectedCount} lines, found ${rows.length}. Review a fresh dry run.`);
    if (options.apply) {
      for (const row of rows) {
        const target = options.services.get(Number(row.hairStyleId));
        const [result] = await connection.query('UPDATE orders SET service_type=? WHERE id=? AND companyId=? AND branchId=? AND date=?', [target, row.id, options.company, options.branch, options.date]);
        if (result.affectedRows !== 1) throw new Error('Order update failed.');
        const [[saved]] = await connection.query('SELECT * FROM orders WHERE id=?', [row.id]);
        const { _pay, ...original } = row;
        assert.deepEqual(saved, { ...original, service_type: target }, 'A field other than service_type changed; rolling back.');
      }
      await connection.commit();
    } else await connection.rollback();
    return report;
  } catch (error) { await connection.rollback(); throw error; }
  finally { await connection.end(); }
}

if (require.main === module) {
  Promise.resolve().then(() => run(parseArgs(process.argv.slice(2))))
    .then(report => console.log(JSON.stringify(report, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { parseArgs, summarize, run };
