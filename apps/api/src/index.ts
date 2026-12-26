import { createApp } from './app.js';
import { loadLocalEnv, readApiConfig } from './config.js';
import { apiPool, assertRuntimeDatabaseRole } from './db.js';

loadLocalEnv();
const { host, port, allowedOrigins, databaseUrl } = readApiConfig(process.env);
const pool = apiPool(databaseUrl);
try { await assertRuntimeDatabaseRole(pool); }
catch (error) { await pool.end(); throw error; }

const app = createApp(pool, { allowedOrigins, secureCookies: process.env.NODE_ENV === 'production' });
const server = app.listen(port, host, (error) => {
  if (!error) return console.log(`Feedback API: http://${host}:${port}/api/health`);
  console.error('API_LISTEN_FAILED', (error as NodeJS.ErrnoException).code);
  process.exitCode = 1;
  void pool.end();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => {
  server.close(() => { void pool.end(); });
  setTimeout(() => server.closeAllConnections(), 10_000).unref();
});
