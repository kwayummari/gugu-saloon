function positiveInteger(value, fallback, max = 2147483647) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}
function poolConfig(env = process.env) {
  return {
    host: env.DB_HOST, port: positiveInteger(env.DB_PORT, 3306, 65535),
    user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME,
    waitForConnections: true,
    connectionLimit: positiveInteger(env.DB_CONNECTION_LIMIT, 10, 1000),
    queueLimit: positiveInteger(env.DB_QUEUE_LIMIT, 100, 100000),
    connectTimeout: positiveInteger(env.DB_CONNECT_TIMEOUT_MS, 10000),
    enableKeepAlive: true, keepAliveInitialDelay: 0,
  };
}
module.exports = { positiveInteger, poolConfig };
