import { crc32, deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir, rm } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { after, before, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import pg from 'pg';
import { argon2id, hash } from 'argon2';
import { SignJWT } from 'jose';
import { createApp } from '../apps/api/src/app.js';
import { apiPool } from '../apps/api/src/db.js';
import { readMaintenanceDatabaseUrl } from '../apps/api/src/config.js';
import { regressionTestEnv } from './helpers/operational-env.js';

setFlagsFromString('--expose-gc');
globalThis.gc ??= runInNewContext('gc') as NodeJS.GCFunction;

const suffix = randomBytes(6).toString('hex'), database = `feedback_stress_${suffix}`, storage = `.local/stress-${suffix}`;
const origin = 'http://127.0.0.1:5174', password = `test-only-${suffix}`, secret = randomBytes(48).toString('hex');
const ownerUrl = new URL(readMaintenanceDatabaseUrl(process.env));
const closers: (() => Promise<unknown>)[] = [];
let owner: pg.Pool, pool: pg.Pool, base: string, admin: Record<string, string>, requester: Record<string, string>, projectId: string, memberId: string;

const call = async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = requester, target = base) => {
  const response = await fetch(target + path, { method, signal: AbortSignal.timeout(20_000),
    headers: { Origin: origin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};
const draft = (changes: Record<string, unknown> = {}) => ({ project_key: 'stress', kind: 'bug', title: '부하 시험', content: '동시 접수 확인', context: { path: '/stress' }, client_submission_id: randomUUID(), ...changes });
const serve = async (database: pg.Pool, changes: Record<string, string> = {}) => {
  const server = createApp(database, { allowedOrigins: [origin], secureCookies: false }, { ...regressionTestEnv, RATE_LIMIT_IP_MAX: '100000000', RATE_LIMIT_USER_MAX: '100000000',
    FEEDBACK_INTEGRATION_SECRET_STRESS: secret, PRIVATE_STORAGE_DIR: storage, ...changes }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.unshift(async () => { server.closeAllConnections(); await new Promise((done) => server.close(done)); });
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
};
const runtimePool = () => {
  const url = new URL(ownerUrl); url.pathname = `/${database}`; url.searchParams.set('options', '-c role=feedback_hub_runtime');
  return apiPool(url.href);
};

before(async () => {
  assert.equal(ownerUrl.hostname, '127.0.0.1');
  const root = new pg.Client({ connectionString: ownerUrl.href });
  await root.connect();
  await root.query(`CREATE DATABASE ${database}`);
  closers.push(async () => { await root.query(`DROP DATABASE ${database} WITH (FORCE)`); await root.end(); await rm(storage, { recursive: true, force: true }); });
  const url = new URL(ownerUrl); url.pathname = `/${database}`;
  owner = new pg.Pool({ connectionString: url.href });
  closers.unshift(() => owner.end());
  const grants = await readFile('docs/security/database-role-review.sql', 'utf8');
  for (const file of (await readdir('apps/api/sql')).sort()) {
    if (file.startsWith('005')) await owner.query(grants.slice(grants.indexOf('GRANT USAGE ON SCHEMA'), grants.lastIndexOf('COMMIT;')));
    await owner.query(await readFile(`apps/api/sql/${file}`, 'utf8'));
  }
  const add = async (name: string) => {
    const id = (await owner.query('INSERT INTO users(external_subject,display_name) VALUES($1,$1) RETURNING id', [name])).rows[0].id;
    await owner.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [id, name, await hash(password, { type: argon2id })]);
    return id as string;
  };
  const adminId = await add('admin'); memberId = await add('member');
  projectId = (await owner.query("INSERT INTO projects(project_key,name) VALUES('stress','stress') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'member')", [projectId, adminId, memberId]);
  await owner.query("INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name) VALUES($1,'stress','stress','feedback-hub','FEEDBACK_INTEGRATION_SECRET_STRESS')", [projectId]);
  pool = runtimePool();
  closers.unshift(() => pool.end());
  base = await serve(pool);
  const now = Math.floor(Date.now() / 1000);
  requester = { Authorization: `Bearer ${await new SignJWT({ iss: 'stress', aud: 'feedback-hub', sub: 'load', iat: now, exp: now + 300, project_key: 'stress' }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret))}` };
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ login_name: 'admin', password }) });
  admin = { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': (await login.json()).data.csrf_token };
});
after(async () => { for (const close of closers) await close(); });

test('잘못된 입력은 서버 오류 없이 4xx로 거부', async (t) => {
  const { body: { data: feedback } } = await call('/feedback', 'POST', draft());
  const profile = { project_key: 'surrogate', name: '이름', project_type: 'cli', technology_stack: ['\ud800'] };
  const nested = `{"reviewed":true,"dom":${'{"type":0,"childNodes":['.repeat(20_000)}${']}'.repeat(20_000)}}`;
  const cases: [string, () => Promise<{ status: number }>, number][] = [
    ['잘못된 주소 인코딩', () => call('/feedback/%E0%A4%A'), 400],
    ['깨진 유니코드 제목', () => call('/feedback', 'POST', draft({ title: '\ud800' })), 400],
    ['깨진 유니코드 실행 환경', () => call('/feedback', 'POST', draft({ context: { source: 'native', app_version: '1', environment: { os: '\ud800' } } })), 400],
    ['깨진 유니코드 프로필', () => call('/projects', 'POST', profile, admin), 400],
    ['지나치게 깊은 DOM', () => call(`/feedback/${feedback.id}/snapshots`, 'POST', nested), 400],
    ['잘린 JSON', () => call('/feedback', 'POST', '{"project_key":'), 400],
    ['범위를 넘는 페이지', () => call('/feedback?page=9007199254740991&limit=100'), 400],
    ['본문 크기 초과', () => call('/feedback', 'POST', JSON.stringify({ content: 'x'.repeat(1_100_000) })), 413]
  ];
  for (const [name, run, expected] of cases) await t.test(name, async () => assert.equal((await run()).status, expected));
});

test('관리자 작업은 지울 수 없는 기록으로 남고 비밀번호는 기록하지 않음', async () => {
  const profile = { name: '기록 확인', project_type: 'web' };
  assert.equal((await call('/projects', 'POST', { ...profile, project_key: 'audited' }, admin)).status, 201);
  assert.equal((await call('/projects/audited', 'PATCH', { ...profile, name: '이름 변경', expected_version: 1 }, admin)).status, 200);
  assert.equal((await call('/projects/audited/members', 'POST', { login_name: 'audited-member', display_name: '새 구성원', password }, admin)).status, 201);
  const { rows } = await owner.query(`SELECT l.*,u.external_subject AS actor FROM admin_audit_log l JOIN users u ON u.id=l.actor_id ORDER BY l.occurred_at`);
  assert.deepEqual(rows.map((row) => [row.actor, row.table_name, row.operation]), [['admin', 'projects', 'INSERT'], ['admin', 'project_members', 'INSERT'],
    ['admin', 'projects', 'UPDATE'], ['admin', 'local_credentials', 'INSERT'], ['admin', 'project_members', 'INSERT']]);
  assert.deepEqual(rows[2].changed_fields, ['name', 'profile_version']);
  assert.ok(!JSON.stringify(rows).includes('argon2'));
  await owner.query("UPDATE local_credentials SET disabled_at=now() WHERE login_name='audited-member'");
  const direct = (await owner.query('SELECT actor_id,operation,changed_fields FROM admin_audit_log ORDER BY occurred_at DESC LIMIT 1')).rows[0];
  assert.deepEqual(direct, { actor_id: null, operation: 'UPDATE', changed_fields: ['disabled_at'] });
  for (const statement of ['SELECT * FROM admin_audit_log', 'DELETE FROM admin_audit_log', "UPDATE admin_audit_log SET operation='DELETE'",
    "INSERT INTO admin_audit_log(database_user,table_name,operation,target,changed_fields) VALUES('x','x','INSERT','{}','{}')"]) {
    await assert.rejects(pool.query(statement), { code: '42501' });
  }
});

test('모든 응답에 보안 헤더 적용', async () => {
  const health = new URL('/api/health', base).href;
  for (const [address, status] of [[health, 200], [`${base}/projects`, 401], [new URL('/unknown', base).href, 404]] as const) {
    const response = await fetch(address);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
    assert.equal(response.headers.get('strict-transport-security'), null);
  }
  const secure = createApp(pool, { allowedOrigins: [origin], secureCookies: true }, { ...regressionTestEnv }).listen(0, '127.0.0.1');
  await once(secure, 'listening');
  try { assert.equal((await fetch(`http://127.0.0.1:${(secure.address() as { port: number }).port}/api/health`)).headers.get('strict-transport-security'), 'max-age=31536000'); }
  finally { secure.closeAllConnections(); await new Promise((done) => secure.close(done)); }
  const blocked = await fetch(health, { headers: { Origin: 'https://attacker.example' } });
  assert.equal(blocked.status, 403); assert.equal(blocked.headers.get('access-control-allow-origin'), null);
});

test('업로드 도중 끊긴 연결은 DB 연결과 파일을 남기지 않음', async () => {
  const { body: { data: feedback } } = await call('/feedback', 'POST', draft());
  const url = new URL(base);
  await Promise.all(Array.from({ length: 40 }, () => new Promise<void>((done) => {
    const socket = connect(Number(url.port), url.hostname, () => {
      socket.write(`POST /api/v1/feedback/${feedback.id}/assets?filename=a.png HTTP/1.1\r\nHost: localhost\r\nAuthorization: ${requester.Authorization}\r\nX-Feedback-Reviewed: true\r\nContent-Type: image/png\r\nContent-Length: 5000000\r\n\r\n`);
      socket.write(Buffer.alloc(100_000)); setTimeout(() => { socket.destroy(); done(); }, 50);
    });
    socket.on('error', () => done());
  })));
  assert.equal((await call(`/feedback/${feedback.id}`)).body.data.assets.length, 0);
  assert.equal(pool.waitingCount, 0);
  assert.equal(pool.idleCount, pool.totalCount);
});

test('DB 연결이 모두 사용 중이면 제한 시간 안에 503으로 응답하고 회복', async () => {
  const busy = runtimePool(); closers.unshift(() => busy.end());
  const target = await serve(busy);
  const held = await Promise.all(Array.from({ length: busy.options.max }, () => busy.connect()));
  const started = performance.now();
  try {
    const { status, body } = await call('/feedback', 'GET', undefined, requester, target);
    assert.equal(status, 503); assert.equal(body.error.code, 'DB_UNAVAILABLE');
    assert.ok(performance.now() - started < 8000);
  } finally { held.forEach((client) => client.release()); }
  assert.equal((await call('/feedback', 'GET', undefined, requester, target)).status, 200);
});

test('잠긴 피드백 행을 기다리는 요청이 연결을 무한히 점유하지 않음', async () => {
  const { body: { data: feedback } } = await call('/feedback', 'POST', draft());
  const blocker = await owner.connect();
  await blocker.query('BEGIN'); await blocker.query('SELECT 1 FROM feedback WHERE id=$1 FOR UPDATE', [feedback.id]);
  try { assert.equal((await call(`/feedback/${feedback.id}/comments`, 'POST', { content: '대기' })).status, 503); }
  finally { await blocker.query('ROLLBACK'); blocker.release(); }
  assert.equal((await call(`/feedback/${feedback.id}/comments`, 'POST', { content: '회복' })).status, 201);
});

test('사용 중인 포트에서는 시작 실패를 종료 코드로 알림', async () => {
  const occupied = createServer().listen(0, '127.0.0.1'); await once(occupied, 'listening');
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'apps/api/src/index.ts'], { env: { ...process.env, API_PORT: String((occupied.address() as { port: number }).port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', (chunk) => { output += chunk; });
  const timer = setTimeout(() => child.kill(), 20_000);
  const [code] = await once(child, 'exit'); clearTimeout(timer); occupied.close();
  assert.equal(code, 1); assert.doesNotMatch(output, /Feedback API:/);
});

test('같은 접수·댓글·상태 변경의 동시 요청은 한 번만 반영', async () => {
  const same = draft();
  const created = await Promise.all(Array.from({ length: 100 }, () => call('/feedback', 'POST', same)));
  assert.deepEqual([201, 200].map((status) => created.filter((item) => item.status === status).length), [1, 99]);
  const id = created[0].body.data.id as string, comment = { content: '동시 댓글', client_submission_id: randomUUID() };
  const comments = await Promise.all(Array.from({ length: 60 }, () => call(`/feedback/${id}/comments`, 'POST', comment)));
  assert.equal(comments.filter((item) => item.status === 201).length, 1); assert.ok(comments.every((item) => item.status < 300));
  const patches = await Promise.all(Array.from({ length: 60 }, () => call(`/feedback/${id}`, 'PATCH', { expected_version: 1, status: 'review', assignee_id: memberId }, admin)));
  assert.deepEqual([200, 409].map((status) => patches.filter((item) => item.status === status).length), [1, 59]);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM notifications WHERE feedback_id=$1 AND type='assigned'", [id])).rows[0].n, 1);
});

test('동시 저장도 프로젝트 저장량 한도를 넘지 않음', async () => {
  const usage = async () => Number((await owner.query('SELECT (SELECT coalesce(sum(octet_length(content)),0) FROM feedback)+(SELECT coalesce(sum(octet_length(content)),0) FROM feedback_comments) AS n')).rows[0].n);
  const limit = await usage() + 50_000, target = await serve(pool, { PROJECT_STORAGE_LIMIT_BYTES: String(limit) });
  const results = await Promise.all(Array.from({ length: 40 }, () => call('/feedback', 'POST', draft({ content: 'x'.repeat(5000) }), requester, target)));
  assert.deepEqual([201, 413].map((status) => results.filter((item) => item.status === status).length), [10, 30]);
  assert.ok(await usage() <= limit);
});

test('지속 부하에서 5xx·연결 누수·메모리 증가 없음', async (t) => {
  await owner.query(`INSERT INTO feedback(project_id,requester_id,kind,title,content,page_path,created_at)
    SELECT $1,(SELECT user_id FROM user_identities LIMIT 1),'bug','누적 자료 '||n,repeat('본문 ',40),'/seed',now()-n*interval '1 minute' FROM generate_series(1,20000) n`, [projectId]);
  await owner.query('ANALYZE');
  const { body: { data: feedback } } = await call('/feedback', 'POST', draft());
  const latencies: Record<string, number[]> = {}, failures: string[] = [];
  let created = 0;
  const actions: [string, () => Promise<{ status: number }>][] = [
    ['list', () => call('/feedback?project_key=stress', 'GET', undefined, admin)], ['search', () => call('/feedback?project_key=stress&q=19999', 'GET', undefined, admin)],
    ['detail', () => call(`/feedback/${feedback.id}`)], ['dashboard', () => call('/projects?view=dashboard', 'GET', undefined, admin)],
    ['notifications', () => call('/notifications', 'GET', undefined, admin)], ['create', async () => { const result = await call('/feedback', 'POST', draft()); if (result.status === 201) created++; return result; }],
    ['comment', () => call(`/feedback/${feedback.id}/comments`, 'POST', { content: '부하 댓글' })]
  ];
  const run = async (seconds: number) => {
    const until = performance.now() + seconds * 1000;
    await Promise.all(Array.from({ length: 48 }, async (_, worker) => {
      for (let index = worker; performance.now() < until; index++) {
        const [name, action] = actions[index % actions.length], started = performance.now();
        try { const { status } = await action(); if (status >= 400) failures.push(`${name}:${status}`); }
        catch (error) { failures.push(`${name}:${(error as Error).name}`); }
        (latencies[name] ??= []).push(performance.now() - started);
      }
    }));
  };
  const before = (await owner.query('SELECT count(*)::int AS n FROM feedback')).rows[0].n;
  const heap = () => { globalThis.gc!(); return process.memoryUsage().heapUsed / 1048576; };
  await run(5); const warm = heap(); await run(15); const final = heap();
  let count = 0;
  for (const [name, values] of Object.entries(latencies)) {
    values.sort((a, b) => a - b); count += values.length;
    t.diagnostic(`${name}: ${values.length}건 p50=${values[values.length >> 1].toFixed(0)}ms p99=${values[Math.floor(values.length * .99)].toFixed(0)}ms`);
  }
  t.diagnostic(`전체 ${(count / 20).toFixed(0)}건/초, 힙 ${warm.toFixed(1)} → ${final.toFixed(1)} MiB, gc=${Boolean(globalThis.gc)}`);
  assert.deepEqual([...new Set(failures)], []);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM feedback')).rows[0].n - before, created);
  assert.equal(pool.waitingCount, 0); assert.equal(pool.idleCount, pool.totalCount);
  assert.ok(final - warm < 30, `힙 증가 ${(final - warm).toFixed(1)} MiB`);
});

test('큰 인수인계 ZIP의 동시 요청이 메모리를 소진하지 않음', async (t) => {
  const large = await serve(pool, { PROJECT_STORAGE_LIMIT_BYTES: String(256 * 1048576) });
  const side = 1700, rows = randomBytes(side * (side * 3 + 1));
  for (let row = 0; row < side; row++) rows[row * (side * 3 + 1)] = 0;
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), check = Buffer.alloc(4);
    size.writeUInt32BE(data.length); check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(side, 0); header.writeUInt32BE(side, 4); header.set([8, 2, 0, 0, 0], 8);
  const image = (seed: number) => { rows[1] = seed; return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 0 })), chunk('IEND', Buffer.alloc(0))]); };
  const prepare = async (images: number) => {
    const { id } = (await call('/feedback', 'POST', draft(), requester, large)).body.data;
    for (let index = 0; index < images; index++) {
      const response = await fetch(`${large}/feedback/${id}/assets?filename=${index}.png`, { method: 'POST', headers: { Origin: origin, ...requester, 'X-Feedback-Reviewed': 'true', 'Content-Type': 'image/png' }, body: image(index) });
      assert.equal(response.status, 201);
    }
    return id as string;
  };
  const id = await prepare(3);
  const download = async (id: string) => {
    const response = await fetch(`${large}/feedback/${id}/handoff.zip`, { headers: admin });
    let size = 0;
    for await (const part of response.body!) size += part.length;
    return { status: response.status, size };
  };
  globalThis.gc?.();
  const start = process.memoryUsage().arrayBuffers;
  let peak = start;
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().arrayBuffers); }, 2);
  const results = await Promise.all(Array.from({ length: 24 }, () => download(id)));
  clearInterval(timer);
  t.diagnostic(`동시 24건 최대 버퍼 증가 ${((peak - start) / 1048576).toFixed(0)} MiB`);
  for (const { status, size } of results) { assert.equal(status, 200); assert.ok(size > rows.length * 3); }
  assert.ok(peak - start < 400 * 1048576, `버퍼 증가 ${((peak - start) / 1048576).toFixed(0)} MiB`);
});
