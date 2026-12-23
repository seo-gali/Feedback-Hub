import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { readApiConfig } from './config.js';
import { createApp } from './app.js';
import { apiPool, assertRuntimeDatabaseRole } from './db.js';

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const { host, port, allowedOrigins, databaseUrl } = readApiConfig(process.env);
const pool = apiPool(databaseUrl);
try { await assertRuntimeDatabaseRole(pool); }
catch (error) { await pool.end(); throw error; }
const app = createApp(pool, { allowedOrigins, secureCookies: process.env.NODE_ENV === 'production' });
const server = app.listen(port, host, () => {
  console.log(`Feedback API: http://${host}:${port}/api/health`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => { void pool.end(); }));
}
