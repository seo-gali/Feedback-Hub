import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { readMaintenanceDatabaseUrl } from '../src/config.js';

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const here = dirname(fileURLToPath(import.meta.url));
const pool = new pg.Pool({ connectionString: readMaintenanceDatabaseUrl(process.env) });
try {
  const client = await pool.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const files = readdirSync(join(here, '../sql')).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
    for (const file of files) {
      const { rowCount } = await client.query('SELECT name FROM schema_migrations WHERE name=$1', [file]);
      if (rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join(here, '../sql', file), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [file]);
        await client.query('COMMIT');
        console.log('Applied:', file);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    console.log('DB migrations complete');
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
