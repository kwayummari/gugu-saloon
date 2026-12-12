const { positiveInteger } = require('./pool_config');
async function timedQuery(pool, sql, params, label) {
  const start = process.hrtime.bigint();
  try {
    return await pool.query({ sql, timeout: positiveInteger(process.env.DB_READ_TIMEOUT_MS, 10000) }, params);
  } finally {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (durationMs >= positiveInteger(process.env.DB_SLOW_QUERY_MS, 500)) {
      // Labels only: never write customer details, credentials or bound values to logs.
      console.warn(JSON.stringify({ event: 'slow_query', query: label, durationMs: Math.round(durationMs) }));
    }
  }
}
module.exports = { timedQuery };
