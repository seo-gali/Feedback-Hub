import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { TestContext } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { argon2id, hash } from 'argon2';
import { SignJWT } from 'jose';
import { createApp } from '../../apps/api/src/app.js';
import { readMaintenanceDatabaseUrl } from '../../apps/api/src/config.js';
import { regressionTestEnv } from './operational-env.js';

loadEnv({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

export async function isolatedApi(t: TestContext, origin = 'http://127.0.0.1:5174') {
  const connectionString = readMaintenanceDatabaseUrl(process.env);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(connectionString).hostname));
  assert.notEqual(process.env.NODE_ENV, 'production');
  const pool = new pg.Pool({ connectionString });
  let client: pg.PoolClient;
  try { client = await pool.connect(); }
  catch (error) { await pool.end(); throw error; }
  await client.query('BEGIN');
  let sequence = 0;
  let rejectNotification = false;
  const database = {
    query: client.query.bind(client),
    async connect() {
      const savepoint = `isolated_test_${++sequence}`;
      return {
        async query(sql: string, values?: unknown[]) {
          if (rejectNotification && /INSERT INTO notifications/.test(sql)) { rejectNotification = false; throw new Error('TEST_NOTIFICATION_FAILURE'); }
          if (sql === 'BEGIN') return client.query(`SAVEPOINT ${savepoint}`);
          if (sql === 'COMMIT') return client.query(`RELEASE SAVEPOINT ${savepoint}`);
          if (sql === 'ROLLBACK') {
            await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            return client.query(`RELEASE SAVEPOINT ${savepoint}`);
          }
          return client.query(sql, values);
        }, release() {}
      };
    }
  } as unknown as pg.Pool;
  const secretA = randomBytes(48).toString('hex');
  const secretB = randomBytes(48).toString('hex');
  const storageDirectory = `${process.env.HUB_TEST_TEMP ?? '.local'}/storage-test-${randomUUID()}`;
  const app = createApp(database, { allowedOrigins: [...new Set([origin, 'http://127.0.0.1:5174'])], secureCookies: false }, {
    ...regressionTestEnv,
    FEEDBACK_INTEGRATION_SECRET_TEST_A: secretA, FEEDBACK_INTEGRATION_SECRET_TEST_B: secretB, PRIVATE_STORAGE_DIR: storageDirectory
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    try { await client.query('ROLLBACK'); } finally { client.release(); await pool.end(); }
  });
  await once(server, 'listening');
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${apiOrigin}/api/v1${path}`, init);
    return { response, body: await response.json() };
  };
  const suffix = randomUUID();
  const password = `test-only-${randomUUID()}`;
  const passwordHash = await hash(password, { type: argon2id });
  const addUser = async (name: string) => {
    const { rows } = await client.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id', [`test:${randomUUID()}`, name]);
    const loginName = `test-${name}-${suffix}`;
    await client.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [rows[0].id, loginName, passwordHash]);
    return { id: rows[0].id as string, loginName, displayName: name };
  };
  const addProject = async (name: string, secretName: string) => {
    const key = `isolated-${name}-${suffix}`;
    const { rows } = await client.query('INSERT INTO projects(project_key,name) VALUES($1,$2) RETURNING id', [key, key]);
    await client.query(
      `INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name) VALUES($1,$2,$2,'feedback-hub',$3)`,
      [rows[0].id, key, secretName]
    );
    return { id: rows[0].id as string, key };
  };
  const admin = await addUser('admin');
  const member = await addUser('member');
  const outsider = await addUser('outsider');
  const a = await addProject('a', 'FEEDBACK_INTEGRATION_SECRET_TEST_A');
  const b = await addProject('b', 'FEEDBACK_INTEGRATION_SECRET_TEST_B');
  await client.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'member'),($4,$5,'member')", [a.id, admin.id, member.id, b.id, outsider.id]);
  const login = async (user = admin) => {
    const result = await request('/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ login_name: user.loginName, password }) });
    assert.equal(result.response.status, 200);
    return { cookie: result.response.headers.get('set-cookie')!.split(';')[0], csrf: result.body.data.csrf_token as string, body: result.body.data };
  };
  const bearer = async (project = a, changes: Record<string, unknown> = {}, secret = project.id === a.id ? secretA : secretB) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ iss: project.key, aud: 'feedback-hub', sub: 'test-requester', iat: now, exp: now + 300, project_key: project.key, ...changes })
      .setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret));
  };
  return { client, database, origin, apiOrigin, request, admin, member, outsider, a, b, login, bearer, password, secretA, secretB, storageDirectory,
    failNextNotification() { rejectNotification = true; } };
}
