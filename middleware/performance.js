const { positiveInteger } = require('../database/pool_config');
function requestTiming(req, res, next) {
  const start = process.hrtime.bigint();
  res.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (durationMs >= positiveInteger(process.env.API_SLOW_REQUEST_MS, 1000)) {
      console.warn(JSON.stringify({ event: 'slow_request', method: req.method,
        route: req.route?.path || 'unmatched', status: res.statusCode, durationMs: Math.round(durationMs) }));
    }
  });
  next();
}
module.exports = { requestTiming };
