import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorMonitor, once, type EventEmitter } from 'node:events';
import { createServer, connect, type Socket } from 'node:net';
import { randomUUID } from 'node:crypto';
import { isolatedApi } from './helpers/isolated-api.js';
import { apiPool, transaction } from '../apps/api/src/db.js';
import { createApp } from '../apps/api/src/app.js';
import { regressionTestEnv } from './helpers/operational-env.js';

function observeDisconnect(source: EventEmitter) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('연결 종료 대기 시간 초과')), 5000);
    source.once(errorMonitor, () => { clearTimeout(timeout); resolve(); });
  });
}

test('테스트 연결만 중단한 뒤 같은 API에서 DB 상태 회복', async t => {
  const url = new URL(process.env.MAINTENANCE_DATABASE_URL!);
  assert.equal(url.host, '127.0.0.1:55433');
  let current: Socket | undefined;
  const proxy = createServer(socket => {
    current = socket;
    const db = connect(55433, '127.0.0.1');
    socket.on('error', () => db.destroy());
    socket.on('close', () => db.destroy());
    db.on('error', () => socket.destroy());
    db.on('close', () => socket.destroy());
    socket.pipe(db).pipe(socket);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  url.port = String((proxy.address() as { port: number }).port);
  const pool = apiPool(url.href);
  const proxyKey = randomUUID();
  const app = createApp(pool, { allowedOrigins: [], secureCookies: false }, { ...regressionTestEnv, FEEDBACK_PROXY_SECRET: proxyKey, RATE_LIMIT_IP_MAX:'3', PRIVATE_STORAGE_DIR: '.local/recovery-e2e' });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await pool.end(); proxy.close(); });
  await once(server, 'listening');
  const health = () => fetch('http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/health', { signal: AbortSignal.timeout(5000) });
  assert.equal((await health()).status, 200);
  const lost = observeDisconnect(pool);
  current!.destroy();
  await lost;
  assert.equal((await health()).status, 200);
  await assert.rejects(transaction(pool, async client => {
    const dropped = observeDisconnect(client);
    current!.destroy();
    await dropped;
    await client.query('SELECT 1');
  }), /connection|client/i);
  assert.equal((await health()).status, 200);
  const urlHealth = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/health';
  const proxied = (ip: string, key: string = proxyKey) => fetch(urlHealth, { headers: { 'X-Feedback-Client-IP': ip, 'X-Feedback-Proxy-Key': key } });
  assert.equal((await proxied('192.0.2.1', 'invalid')).status, 429);
  for (let i = 0; i < 3; i++) assert.equal((await proxied('192.0.2.1')).status, 200);
  assert.equal((await proxied('192.0.2.1')).status, 429);
  assert.equal((await proxied('192.0.2.2')).status, 200);
});

test('프로젝트 관리자만 일반 구성원 추가 및 기존 계정 연결', async t => {
  const f = await isolatedApi(t);
  const admin = await f.login(), member = await f.login(f.member);
  const path = '/projects/' + f.a.key + '/members';
  const post = (session: typeof admin, data: object, target = path) => f.request(target, {
    method: 'POST', headers: { Origin: f.origin, Cookie: session.cookie, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  const account = { login_name: f.outsider.loginName };
  assert.equal((await post(member, account)).response.status, 403);
  assert.equal((await post(admin, account, '/projects/' + f.b.key + '/members')).response.status, 403);
  assert.equal((await post(admin, { ...account, role: 'admin' })).response.status, 400);
  assert.equal((await post(admin, account)).response.status, 201);
  assert.equal((await post(admin, account)).response.status, 409);
  const loginName = 'new-' + randomUUID();
  assert.equal((await post(admin, { login_name: loginName, display_name: '검증', password: f.password })).response.status, 201);
  const session = await f.login({ ...f.member, loginName });
  assert.deepEqual(session.body.projects.map((p: { role: string }) => p.role), ['member']);
  assert.equal((await f.request('/missing', { headers: { Cookie: admin.cookie } })).response.status, 404);
  const unsupported = await f.request('/auth/login', { method:'POST', headers:{Origin:f.origin,'Content-Type':'application/json; charset=ascii'}, body:'{}' });
  assert.equal(unsupported.response.status, 415);
  assert.ok(unsupported.response.headers.get('x-request-id'));
});
