import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { argon2id, hash } from 'argon2';
import { SignJWT } from 'jose';
import { createApp } from '../apps/api/src/app.js';
import { bootstrapAdmin, readBootstrapEnvironment } from '../apps/api/src/bootstrap.js';
import { digest } from '../apps/api/src/auth.js';
import { readMaintenanceDatabaseUrl } from '../apps/api/src/config.js';
import { regressionTestEnv } from './helpers/operational-env.js';

loadEnv({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

test('실제 PostgreSQL 인증·권한 통합 검사 (생성 데이터는 트랜잭션 롤백)', async (t) => {
  const connectionString = readMaintenanceDatabaseUrl(process.env);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(connectionString).hostname) || process.env.NODE_ENV === 'production') {
    throw new Error('인증 검사는 로컬 개발 DB에서만 실행합니다.');
  }
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  await client.query('BEGIN');
  let sequence = 0;
  const database = {
    query: client.query.bind(client),
    async connect() {
      const savepoint = `auth_test_${++sequence}`;
      return {
        async query(sql: string, values?: unknown[]) {
          if (sql === 'BEGIN') return client.query(`SAVEPOINT ${savepoint}`);
          if (sql === 'COMMIT') return client.query(`RELEASE SAVEPOINT ${savepoint}`);
          if (sql === 'ROLLBACK') {
            await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            return client.query(`RELEASE SAVEPOINT ${savepoint}`);
          }
          return client.query(sql, values);
        },
        release() {}
      };
    }
  } as unknown as pg.Pool;
  const origin = 'http://127.0.0.1:5174';
  const secretA = randomBytes(48).toString('hex');
  const secretB = randomBytes(48).toString('hex');
  const app = createApp(database, { allowedOrigins: [origin], secureCookies: false }, {
    ...regressionTestEnv,
    FEEDBACK_INTEGRATION_SECRET_TEST_A: secretA,
    FEEDBACK_INTEGRATION_SECRET_TEST_B: secretB
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/v1`;
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  });

  const suffix = randomUUID();
  const password = `test-only-${randomUUID()}`;
  await t.test('최초 관리자 Argon2id·프로젝트 생성과 반복 생성 거부', async () => {
    const { rowCount } = await client.query('SELECT 1 FROM local_credentials LIMIT 1');
    const input = readBootstrapEnvironment({ ADMIN_ID: `initial-${suffix}`, ADMIN_PW: password })!;
    if (!rowCount) {
      const admin = await bootstrapAdmin(database, input);
      const { rows } = await client.query(
        `SELECT c.password_hash,m.role FROM local_credentials c JOIN project_members m ON m.user_id=c.user_id
         JOIN projects p ON p.id=m.project_id WHERE c.user_id=$1 AND p.project_key='boiler-ops-agent'`, [admin.id]
      );
      assert.equal(rows[0].role, 'admin');
      assert.match(rows[0].password_hash, /^\$argon2id\$/);
      assert.ok(!rows[0].password_hash.includes(password));
    }
    await assert.rejects(bootstrapAdmin(database, input), { code: 'ALREADY_INITIALIZED' });
    await assert.rejects(bootstrapAdmin(database, { ...input, password: 'short' }), { code: 'INVALID_INPUT' });
  });

  const passwordHash = await hash(password, { type: argon2id });
  const addUser = async (name: string) => {
    const { rows } = await client.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id', [`local:${randomUUID()}`, name]);
    const id = rows[0].id;
    const loginName = `${name}-${suffix}`;
    await client.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [id, loginName, passwordHash]);
    return { id, loginName };
  };
  const admin = await addUser('admin');
  const member = await addUser('member');
  const addProject = async (letter: string, secretName: string) => {
    const key = `auth-${letter}-${suffix}`;
    const { rows } = await client.query('INSERT INTO projects(project_key,name) VALUES($1,$2) RETURNING id', [key, `검사 ${letter}`]);
    const id = rows[0].id;
    await client.query(
      `INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name)
       VALUES($1,$2,$2,'feedback-hub',$3)`, [id, key, secretName]
    );
    return { id, key };
  };
  const a = await addProject('a', 'FEEDBACK_INTEGRATION_SECRET_TEST_A');
  const b = await addProject('b', 'FEEDBACK_INTEGRATION_SECRET_TEST_B');
  await client.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'member')", [a.id, admin.id, member.id]);

  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${base}${path}`, init);
    return { response, body: await response.json() };
  };
  const login = async (loginName = admin.loginName) => {
    const result = await request('/auth/login', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ login_name: loginName, password })
    });
    assert.equal(result.response.status, 200);
    const rawCookie = result.response.headers.get('set-cookie')!;
    return { cookie: rawCookie.split(';')[0], rawCookie, csrf: result.body.data.csrf_token as string, body: result.body.data };
  };
  const bearer = async (project = a, secret = secretA, changes: Record<string, unknown> = {}, algorithm = 'HS256') => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ iss: project.key, aud: 'feedback-hub', sub: 'same-external-subject', iat: now, exp: now + 300,
      project_key: project.key, ...changes }).setProtectedHeader({ alg: algorithm }).sign(new TextEncoder().encode(secret));
  };

  await t.test('로그인 오류·Origin·JSON 검증 및 오류 응답 비밀값 비노출', async () => {
    assert.equal((await request('/auth/me')).response.status, 401);
    const body = JSON.stringify({ login_name: admin.loginName, password: 'wrong-password' });
    assert.equal((await request('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).response.status, 403);
    const wrong = await request('/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body });
    assert.equal(wrong.response.status, 401);
    assert.deepEqual(Object.keys(wrong.body.error).sort(), ['code', 'message']);
    assert.ok(!JSON.stringify(wrong.body).includes(password));
    const invalid = await request('/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{broken' });
    assert.equal(invalid.response.status, 400);
    assert.equal(invalid.body.error.code, 'INVALID_JSON');
  });

  await t.test('세션 쿠키·해시 저장·CSRF·로그아웃 무효화', async () => {
    const session = await login();
    assert.match(session.rawCookie, /HttpOnly/i);
    assert.match(session.rawCookie, /SameSite=Lax/i);
    assert.match(session.rawCookie, /Path=\/api\/v1/i);
    const rawToken = session.cookie.split('=')[1];
    const { rows } = await client.query('SELECT token_hash FROM admin_sessions WHERE token_hash=$1', [digest(rawToken)]);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].token_hash !== rawToken, '세션 원문을 DB에 저장하지 않음');
    const me = await request('/auth/me', { headers: { Cookie: session.cookie } });
    assert.equal(me.response.status, 200);
    assert.equal(me.body.data.user.id, admin.id);
    assert.ok(me.body.data.csrf_token === session.csrf, '현재 세션의 CSRF 검증값 일치');
    assert.equal((await request('/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: session.cookie } })).response.status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: session.cookie, 'X-CSRF-Token': '0'.repeat(64) } })).response.status, 403);
    const logout = await request('/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: session.cookie, 'X-CSRF-Token': session.csrf } });
    assert.equal(logout.response.status, 200);
    assert.equal((await request('/auth/me', { headers: { Cookie: session.cookie } })).response.status, 401);
  });

  await t.test('프로젝트 멤버십과 다른 프로젝트 접근 차단', async () => {
    const session = await login(member.loginName);
    const listed = await request('/projects', { headers: { Cookie: session.cookie } });
    assert.deepEqual(listed.body.data.map((p: { id: string }) => p.id), [a.id]);
    assert.deepEqual(listed.body.data, session.body.projects);
    assert.deepEqual(Object.keys(listed.body.data[0]).sort(), ['id', 'name', 'project_key', 'role']);
    const headers = { Cookie: session.cookie };
    const dashboard = await request('/projects?view=dashboard', { headers });
    const search = await request(`/projects?q=${a.key}`, { headers });
    assert.equal(dashboard.response.status, 200);
    assert.equal(search.response.status, 200);
    assert.deepEqual(search.body.data, dashboard.body.data);
    assert.equal(search.body.data[0].id, a.id);
    assert.equal(search.body.data[0].project_type, 'web');
    assert.deepEqual((await request(`/projects?q=${b.key}`, { headers })).body.data, []);
    assert.equal((await request('/projects?view=unknown', { headers })).response.status, 400);
    const members = await request(`/projects/${a.key}/members`, { headers: { Cookie: session.cookie } });
    assert.equal(members.response.status, 200);
    assert.equal(members.body.data.length, 2);
    assert.ok(members.body.data.every((m: object) => !('password_hash' in m) && !('login_name' in m)));
    assert.equal((await request(`/projects/${b.key}/members`, { headers: { Cookie: session.cookie } })).response.status, 403);
    await client.query('UPDATE project_members SET role=$1 WHERE project_id=$2 AND user_id=$3', ['admin', a.id, member.id]);
    const me = await request('/auth/me', { headers: { Cookie: session.cookie } });
    assert.equal(me.body.data.projects[0].role, 'admin');
  });

  await t.test('JWT 서명·발급자·audience·프로젝트·시각·알고리즘 위조 거부', async () => {
    const now = Math.floor(Date.now() / 1000);
    const invalid = [
      'broken.jwt', await bearer(a, secretB), await bearer(a, secretA, { iss: 'unknown' }),
      await bearer(a, secretA, { aud: 'other' }), await bearer(a, secretA, { project_key: b.key }),
      await bearer(a, secretA, { exp: now - 1, iat: now - 301 }),
      await bearer(a, secretA, { exp: now + 301 }), await bearer(a, secretA, { iat: now + 10 }),
      await bearer(a, secretA, { iat: undefined }), await bearer(a, secretA, { sub: '' }),
      await bearer(a, secretA, {}, 'HS384')
    ];
    for (const token of invalid) {
      const result = await request(`/projects/${a.key}/members`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(result.response.status, 401);
      assert.equal(result.body.error.code, 'UNAUTHENTICATED');
    }
  });

  await t.test('provider+sub 매핑·반복 호출·JWT 역할 주장으로 승격 불가', async () => {
    for (const project of [a, a, b]) {
      const token = await bearer(project, project.id === a.id ? secretA : secretB, { role: 'admin', display_name: '관리자 주장' });
      assert.equal((await request(`/projects/${project.key}/members`, { headers: { Authorization: `Bearer ${token}` } })).response.status, 403);
    }
    const { rows } = await client.query('SELECT user_id,provider FROM user_identities WHERE provider IN ($1,$2)', [a.key, b.key]);
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].user_id, rows[1].user_id);
    assert.equal((await client.query('SELECT 1 FROM project_members WHERE user_id=ANY($1::uuid[])', [rows.map((r) => r.user_id)])).rowCount, 0);
    const session = await login();
    assert.equal((await request('/auth/me', { headers: { Cookie: session.cookie, Authorization: 'Bearer invalid' } })).response.status, 401);
  });

  await t.test('만료·비활성 계정·중복 쿠키 거부', async () => {
    const session = await login();
    assert.equal((await request('/auth/me', { headers: { Cookie: `${session.cookie}; ${session.cookie}` } })).response.status, 401);
    await client.query("UPDATE admin_sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1", [digest(session.cookie.split('=')[1])]);
    assert.equal((await request('/auth/me', { headers: { Cookie: session.cookie } })).response.status, 401);
    const next = await login();
    await client.query('UPDATE local_credentials SET disabled_at=now() WHERE user_id=$1', [admin.id]);
    assert.equal((await request('/auth/me', { headers: { Cookie: next.cookie } })).response.status, 401);
    await client.query('UPDATE local_credentials SET disabled_at=NULL WHERE user_id=$1', [admin.id]);
  });

  await t.test('연동 비활성화 및 허용되지 않은 환경 변수 참조 거부', async () => {
    const token = await bearer();
    await client.query('UPDATE project_integrations SET enabled=false WHERE project_id=$1', [a.id]);
    assert.equal((await request('/projects', { headers: { Authorization: `Bearer ${token}` } })).response.status, 401);
    await client.query("UPDATE project_integrations SET enabled=true,secret_env_name='DATABASE_URL' WHERE project_id=$1", [a.id]);
    assert.equal((await request('/projects', { headers: { Authorization: `Bearer ${token}` } })).response.status, 401);
    await client.query("UPDATE project_integrations SET secret_env_name='FEEDBACK_INTEGRATION_SECRET_TEST_A' WHERE project_id=$1", [a.id]);
  });

  await t.test('반복 실패 로그인 요청 제한', async () => {
    await login();
    const options = { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ login_name: `missing-${suffix}`, password: 'invalid' }) };
    for (let attempt = 0; attempt < 20; attempt++) {
      if (attempt === 10) await login(member.loginName);
      assert.equal((await request('/auth/login', options)).response.status, 401);
    }
    const limited = await request('/auth/login', options);
    assert.equal(limited.response.status, 429);
    assert.equal(limited.response.headers.get('access-control-allow-origin'), origin);
    assert.ok(Number(limited.response.headers.get('retry-after')) > 0);
  });
});

test('관리자 환경 설정 없는 CLI는 비대화형 입력으로 계정을 만들지 않음', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'apps/api/scripts/bootstrap.ts'], {
    encoding: 'utf8', timeout: 10_000, env: { ...process.env, ADMIN_ID: '', ADMIN_PW: '' }
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /일반 터미널에서 실행/);
  assert.ok(!result.stdout.includes('관리자 생성 완료'));
});

test('관리자 환경 설정은 두 값을 함께 요구하고 비밀번호 공백을 보존', () => {
  assert.equal(readBootstrapEnvironment({}), null);
  assert.throws(() => readBootstrapEnvironment({ ADMIN_ID: 'test-admin' }), { code: 'INVALID_INPUT' });
  assert.throws(() => readBootstrapEnvironment({ ADMIN_PW: randomUUID() }), { code: 'INVALID_INPUT' });
  assert.deepEqual(readBootstrapEnvironment({ ADMIN_ID: ' test-admin ', ADMIN_PW: ' test-password ' }), {
    loginName: 'test-admin', displayName: 'test-admin', password: ' test-password '
  });
});

test('환경 변수의 짧은 비밀번호는 거부하고 출력하지 않음', () => {
  const marker = 'short-test';
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'apps/api/scripts/bootstrap.ts'], {
    encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, ADMIN_ID: 'test-only-admin', ADMIN_PW: marker }
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /12~128자/);
  assert.ok(!`${result.stdout}${result.stderr}`.includes(marker));
  assert.ok(!result.stdout.includes('관리자 생성 완료'));
});
