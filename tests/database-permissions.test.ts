import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';
import { argon2id, hash } from 'argon2';
import { SignJWT } from 'jose';
import { createApp } from '../apps/api/src/app.js';
import { assertRuntimeDatabaseRole } from '../apps/api/src/db.js';
import { readDatabaseUrl, readMaintenanceDatabaseUrl } from '../apps/api/src/config.js';
import { secretRedactor } from '../apps/api/src/redaction.js';
import { regressionTestEnv } from './helpers/operational-env.js';

loadEnv({ path: new URL('../.env', import.meta.url) });

test('제한 DB 계정의 실제 접속·차단·전체 API 흐름', async t => {
  const database = process.env.DB_PERMISSION_TEST_DATABASE;
  assert.ok(database && /^feedback_restore_[a-f0-9]+_2$/.test(database), '복원한 격리 DB 이름이 필요합니다.');
  assert.notEqual(process.env.NODE_ENV, 'production');
  const runtimeUrl = new URL(readDatabaseUrl(process.env));
  const maintenanceUrl = new URL(readMaintenanceDatabaseUrl(process.env));
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(runtimeUrl.hostname));
  assert.equal(runtimeUrl.host, maintenanceUrl.host);
  runtimeUrl.pathname = maintenanceUrl.pathname = '/' + database;
  const runtime = new pg.Pool({ connectionString: runtimeUrl.href, connectionTimeoutMillis: 5000 });
  const maintenance = new pg.Pool({ connectionString: maintenanceUrl.href, connectionTimeoutMillis: 5000 });
  t.after(async () => { await runtime.end(); await maintenance.end(); });
  const checks: string[] = [];
  const role = await assertRuntimeDatabaseRole(runtime);
  await t.test('관리 권한·소유권·역할 승격 및 잘못된 비밀번호 차단', async () => {
    assert.equal(role.role, 'feedback_hub_app');
    await assert.rejects(assertRuntimeDatabaseRole(maintenance), /실행 전용 역할/);
    const wrongUrl = new URL(runtimeUrl); wrongUrl.password = randomBytes(48).toString('hex');
    const wrong = new pg.Pool({ connectionString: wrongUrl.href, connectionTimeoutMillis: 5000 });
    try { await assert.rejects(wrong.query('SELECT 1'), { code: '28P01' }); }
    finally { await wrong.end(); }
    const client = await runtime.connect();
    try {
      const owner = maintenanceUrl.username.replaceAll('"', '""');
      for (const sql of [
        `CREATE TABLE public.permission_test_${randomBytes(8).toString('hex')}(id int)`,
        `CREATE ROLE permission_test_${randomBytes(8).toString('hex')}`,
        `SET ROLE "${owner}"`,
        'ALTER ROLE feedback_hub_app SUPERUSER',
        'SELECT * FROM public.schema_migrations',
        "INSERT INTO public.projects(project_key,name) VALUES('permission-test','permission-test')",
        'UPDATE public.local_credentials SET login_name=login_name WHERE false',
        'EXPLAIN DELETE FROM public.feedback'
      ]) {
        await client.query('BEGIN');
        try { await assert.rejects(client.query(sql), { code: '42501' }); }
        finally { await client.query('ROLLBACK'); }
      }
      const permissions = (await client.query("SELECT has_table_privilege(current_user,'public.feedback','TRUNCATE') AS truncate,has_table_privilege(current_user,'public.feedback','DELETE') AS delete")).rows[0];
      assert.deepEqual(permissions, { truncate: false, delete: false });
    } finally { client.release(); }
    checks.push('Actual password authentication, eight denied SQL operations, no DELETE/TRUNCATE, startup rejects maintenance role');
  });

  const suffix = randomUUID(), password = 'test-only-' + randomUUID(), secret = randomBytes(48).toString('hex');
  const passwordHash = await hash(password, { type: argon2id });
  const client = await maintenance.connect();
  const users: { id: string; loginName: string }[] = [];
  let project: { id: string; key: string };
  try {
    await client.query('BEGIN');
    for (const name of ['admin', 'member', 'outsider']) {
      const id = (await client.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id', ['permission-' + randomUUID(), name])).rows[0].id;
      const loginName = 'permission-' + name + '-' + suffix;
      await client.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [id, loginName, passwordHash]);
      users.push({ id, loginName });
    }
    const key = 'permission-' + suffix;
    const id = (await client.query('INSERT INTO projects(project_key,name) VALUES($1,$2) RETURNING id', [key, 'test-only DB permissions'])).rows[0].id;
    project = { id, key };
    await client.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'member')", [id, users[0].id, users[1].id]);
    await client.query("INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name) VALUES($1,$2,$2,'feedback-hub','FEEDBACK_INTEGRATION_SECRET_PERMISSIONS')", [id, key]);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  const origin = 'http://127.0.0.1:5174';
  const storage = '.local/permission-storage-' + suffix;
  const app = createApp(runtime, { allowedOrigins: [origin], secureCookies: false }, { ...regressionTestEnv, FEEDBACK_INTEGRATION_SECRET_PERMISSIONS: secret, PRIVATE_STORAGE_DIR: storage });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done())));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const request = async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(base + path, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const login = async (user: typeof users[number]) => {
    const result = await request('/auth/login', 'POST', { login_name: user.loginName, password });
    assert.equal(result.status, 200);
    return { Cookie: result.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': result.body.data.csrf_token };
  };
  const admin = await login(users[0]), member = await login(users[1]), outsider = await login(users[2]);
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ iss: project.key, aud: 'feedback-hub', sub: 'permission-requester', iat: now, exp: now + 300, project_key: project.key })
    .setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret));
  const requester = { Authorization: 'Bearer ' + token };
  let feedback: any;
  await t.test('로그인·프로젝트 격리·JWT 사용자 생성·접수·댓글·멘션·알림', async () => {
    assert.equal((await request('/projects')).status, 401);
    const created = await request('/feedback', 'POST', { project_key: project.key, kind: 'bug', title: 'test-only restricted database', content: 'permission regression', context: { path: '/permission-regression' }, client_submission_id: randomUUID() }, requester);
    assert.equal(created.status, 201); feedback = created.body.data;
    assert.equal((await request(`/feedback/${feedback.id}`, 'GET', undefined, outsider)).status, 404);
    assert.equal((await request(`/feedback/${feedback.id}`, 'PATCH', { expected_version: 1, status: 'review' }, member)).status, 403);
    assert.equal((await request(`/feedback/${feedback.id}/comments`, 'POST', { content: 'test-only mention', mentioned_user_ids: [users[1].id], visibility: 'public' }, admin)).status, 201);
    const notices = await request('/notifications', 'GET', undefined, member);
    assert.ok(notices.body.data.items.some((item: any) => item.feedback_id === feedback.id));
    assert.equal((await request('/notifications/read-all', 'PATCH', {}, member)).status, 200);
    checks.push('Actual runtime pool: login, cross-user denial, JWT identity creation, feedback, comments, mentions and notifications');
  });
  await t.test('파일·정적 스냅샷·증빙·ZIP·상태 변경·재요청·세션 폐기', async () => {
    const metadata = await readFile('docs/results/15-pg-client-hashes.json');
    assert.equal(createHash('sha256').update(metadata).digest('hex'), 'b5d113b27787dedf0e96006952595b3d246e639f26df7b64cebfb6f2917c742c');
    const fixture = JSON.parse(metadata.toString()).image_fixture;
    const png = await readFile(new URL('./fixtures/backup-fixture.png', import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'), fixture.sha256);
    const uploaded = await fetch(`${base}/feedback/${feedback.id}/assets?filename=test-only.png&kind=before`, { method: 'POST', headers: { ...admin, Origin: origin, 'Content-Type': 'image/png', 'X-Feedback-Reviewed': 'true' }, body: png });
    assert.equal(uploaded.status, 201); const asset = (await uploaded.json()).data;
    const download = await fetch(`${base}/feedback/${feedback.id}/assets/${asset.id}`, { headers: admin });
    assert.equal(download.status, 200);
    assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'), asset.sha256);
    const snapshot = await request(`/feedback/${feedback.id}/snapshots`, 'POST', { reviewed: true, image_asset_id: asset.id, dom: { type: 0, childNodes: [{ type: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, textContent: 'test-only static evidence' }] }] } }, requester);
    assert.equal(snapshot.status, 201);
    assert.equal((await request(`/feedback/${feedback.id}/evidence`, 'POST', { before_asset_id: asset.id, root_cause: 'test-only', change_summary: 'runtime permissions', verification: 'actual API' }, admin)).status, 201);
    const zip = await fetch(`${base}/feedback/${feedback.id}/handoff.zip`, { headers: admin });
    assert.equal(zip.status, 200);
    assert.equal(createHash('sha256').update(Buffer.from(await zip.arrayBuffer())).digest('hex'), zip.headers.get('x-content-sha256'));
    for (const [expected_version, status] of [[1, 'review'], [2, 'progress'], [3, 'done']]) {
      const result = await request(`/feedback/${feedback.id}`, 'PATCH', { expected_version, status, assignee_id: users[1].id }, admin);
      assert.equal(result.status, 200);
    }
    const again = await request(`/feedback/${feedback.id}/re-request`, 'POST', { expected_version: 4, content: 'test-only followup' }, requester);
    assert.equal(again.status, 200); assert.equal(again.body.data.status, 're_requested');
    assert.equal((await request('/auth/logout', 'POST', {}, admin)).status, 200);
    assert.equal((await request('/auth/me', 'GET', undefined, admin)).status, 401);
    checks.push('Actual runtime pool: asset hash, static snapshot, evidence, ZIP hash, workflow/re-request and logout replay denial');
  });
  await t.test('관리 접속 URL과 비밀번호를 자료에서 마스킹', () => {
    const password = 'test-only-maintenance-secret-48';
    const url = `postgresql://test-only:${password}@127.0.0.1/test_only`;
    const redact = secretRedactor({ MAINTENANCE_DATABASE_URL: url });
    assert.ok(!redact.text(url + ' ' + password).includes(password));
    assert.equal(redact.contains(Buffer.from(password)), true);
    checks.push('Maintenance URL and decoded password redaction');
  });
  const passed = checks.length === 4;
  const result = { passed, database, role, checks, mockedDatabase: false, sourceDataChanged: false, retainedFixture: { project: project.key, users: users.length, storage }, valuesPrinted: false };
  await writeFile(storage + '/result.json', JSON.stringify(result, null, 2));
  assert.equal(passed, true);
});
