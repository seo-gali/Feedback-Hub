import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import pg from 'pg';
import { parseEnv } from 'node:util';
import { argon2id, hash } from 'argon2';
import { SignJWT } from 'jose';
import { sanitizeSnapshot, snapshotHtml } from '@feedback-hub/contracts';
import { createApp } from '../apps/api/src/app.js';
import { assertRuntimeDatabaseRole } from '../apps/api/src/db.js';
import { readDatabaseUrl, readMaintenanceDatabaseUrl } from '../apps/api/src/config.js';
import { regressionTestEnv } from './helpers/operational-env.js';

test('운영 보완의 실제 제한 계정·다중 연결 API 통합', async t => {
  const environment = parseEnv(await readFile(new URL('../.env', import.meta.url), 'utf8'));
  const database = process.env.OPERATIONAL_TEST_DATABASE;
  assert.ok(database && /^feedback_restore_[a-f0-9]+_2$/.test(database), '준비된 격리 복원 DB를 OPERATIONAL_TEST_DATABASE로 지정해 주세요.');
  assert.notEqual(environment.NODE_ENV, 'production');
  const runtimeUrl = new URL(readDatabaseUrl(environment)), ownerUrl = new URL(readMaintenanceDatabaseUrl(environment));
  assert.equal(runtimeUrl.host, ownerUrl.host);
  assert.equal(runtimeUrl.hostname, '127.0.0.1');
  assert.notEqual(runtimeUrl.username, ownerUrl.username);
  runtimeUrl.pathname = ownerUrl.pathname = '/' + database;
  const owner = new pg.Pool({ connectionString: ownerUrl.href, connectionTimeoutMillis: 5000 });
  const pools = [0, 1].map(index => new pg.Pool({ connectionString: runtimeUrl.href, connectionTimeoutMillis: 5000, application_name: 'feedback-hub-operational-' + index }));
  t.after(async () => { await Promise.all(pools.map(pool => pool.end())); await owner.end(); });
  const roles = await Promise.all(pools.map(pool => assertRuntimeDatabaseRole(pool)));
  assert.equal(roles[0].role, 'feedback_hub_app');
  const backendPids = await Promise.all(pools.map(async pool => (await pool.query('SELECT pg_backend_pid() AS id')).rows[0].id));
  assert.notEqual(backendPids[0], backendPids[1]);
  const suffix = randomUUID(), secret = randomBytes(48).toString('hex'), password = 'test-only-' + randomUUID();
  const origin = 'http://127.0.0.1:5174', storage = '.local/operational-storage-' + suffix;
  const env = { ...regressionTestEnv, PROJECT_STORAGE_LIMIT_BYTES: '1048576', FEEDBACK_INTEGRATION_SECRET_OPERATIONS: secret, PRIVATE_STORAGE_DIR: storage };
  const checks: string[] = [];
  const serve = async (overrides: Record<string, string> = {}, pool = pools[0], dropResponse = false) => {
    const wrapper = express();
    if (dropResponse) wrapper.use((req, res, next) => {
      const json = res.json.bind(res);
      res.json = body => {
        if (req.get('X-Test-Drop-After-Commit') === 'true' && res.statusCode === 201) { res.destroy(); return res; }
        return json(body);
      };
      next();
    });
    wrapper.use(createApp(pool, { allowedOrigins: [origin], secureCookies: false }, { ...env, ...overrides }));
    const server = wrapper.listen(0, '127.0.0.1');
    t.after(() => new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done())));
    await once(server, 'listening');
    return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  };
  const bases = [await serve(), await serve({}, pools[1])];
  const request = async (base: string, path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(base + '/api/v1' + path, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const users: { id: string; login: string }[] = [];
  const passwordHash = await hash(password, { type: argon2id });
  for (const name of ['admin', 'member', 'outsider']) {
    const id = (await owner.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id', ['operations-' + randomUUID(), name])).rows[0].id;
    const login = 'operations-' + name + '-' + suffix;
    await owner.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [id, login, passwordHash]);
    users.push({ id, login });
  }
  const login = async (index = 0) => {
    const result = await request(bases[0], '/auth/login', 'POST', { login_name: users[index].login, password });
    assert.equal(result.status, 200);
    const { data } = result.body;
    return { Cookie: result.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': data.csrf_token as string };
  };
  const admin = await login(), member = await login(1), outsider = await login(2);
  const project = async () => {
    const key = 'operations-' + randomUUID();
    const id = (await owner.query('INSERT INTO projects(project_key,name) VALUES($1,$1) RETURNING id', [key])).rows[0].id;
    await owner.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'member')", [id, users[0].id, users[1].id]);
    await owner.query("INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name) VALUES($1,$2,$2,'feedback-hub','FEEDBACK_INTEGRATION_SECRET_OPERATIONS')", [id, key]);
    return { id: id as string, key };
  };
  const create = async (p: { key: string }, content = 'test-only', base = bases[0], key = randomUUID()) => request(base, '/feedback', 'POST', {
    project_key: p.key, kind: 'bug', title: 'test-only operations', content, context: { path: '/operations' }, client_submission_id: key
  }, admin);
  const comment = (base: string, id: string, body: unknown, headers: Record<string, string> = admin) => request(base, `/feedback/${id}/comments`, 'POST', body, headers);
  const usage = async (id: string) => Number((await owner.query(`SELECT (
    coalesce((SELECT sum(a.size_bytes) FROM feedback_assets a JOIN feedback f ON f.id=a.feedback_id WHERE f.project_id=$1),0)
    + coalesce((SELECT sum(octet_length(content)) FROM feedback WHERE project_id=$1),0)
    + coalesce((SELECT sum(octet_length(c.content)) FROM feedback_comments c JOIN feedback f ON f.id=c.feedback_id WHERE f.project_id=$1),0))::text AS bytes`, [id])).rows[0].bytes);
  const pad = async (p: { id: string }, remaining: number) => {
    const amount = 1048576 - await usage(p.id) - remaining;
    assert.ok(amount > 0);
    await owner.query("INSERT INTO feedback(project_id,requester_id,kind,title,content) VALUES($1,$2,'other','test-only quota padding',repeat('x',$3))", [p.id, users[0].id, amount]);
    assert.equal(await usage(p.id), 1048576 - remaining);
  };
  const fixtureManifest = await readFile('docs/results/15-pg-client-hashes.json');
  assert.equal(createHash('sha256').update(fixtureManifest).digest('hex'), 'b5d113b27787dedf0e96006952595b3d246e639f26df7b64cebfb6f2917c742c');
  const fixture = JSON.parse(fixtureManifest.toString()).image_fixture, png = await readFile(new URL('./fixtures/backup-fixture.png', import.meta.url));
  assert.equal(createHash('sha256').update(png).digest('hex'), fixture.sha256);
  const upload = (base: string, id: string, query = '') => fetch(`${base}/api/v1/feedback/${id}/assets?filename=test-only.png${query}`, {
    method: 'POST', headers: { ...admin, Origin: origin, 'Content-Type': 'image/png', 'X-Feedback-Reviewed': 'true' }, body: png
  });

  await t.test('IP 5회/10초·헤더 위조·경로/메서드 변경·본문 파싱 이전 차단', async () => {
    const base = await serve({ RATE_LIMIT_IP_MAX: '5', RATE_LIMIT_USER_MAX: '3' });
    assert.equal((await request(base, '/projects')).status, 401);
    assert.equal((await fetch(base + '/api/health')).status, 200);
    assert.equal((await fetch(base + '/api/v1/projects', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } })).status, 204);
    assert.equal((await request(base, '/auth/me', 'GET', undefined, admin)).status, 200);
    assert.equal((await request(base, '/projects', 'GET', undefined, { ...admin, 'X-Forwarded-For': '198.51.100.1', Forwarded: 'for=198.51.100.2' })).status, 200);
    for (const path of ['/API/health', '/api/v1/projects?ignored=1']) {
      const result = await fetch(base + path, { headers: { 'X-Forwarded-For': randomUUID(), 'X-Real-IP': '198.51.100.3' } });
      assert.equal(result.status, 429); assert.ok(Number(result.headers.get('retry-after')) > 0);
      assert.equal(result.headers.get('cache-control'), 'no-store');
    }
    assert.equal((await fetch(base + '/api/v1/projects', { method: 'OPTIONS', headers: { Origin: origin } })).status, 429);
    assert.equal((await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(1048577) })).status, 429);
    checks.push('IP 5/10: anonymous, authenticated, health, OPTIONS, spoofed headers, case variants and oversized bodies');
  });

  await t.test('프로젝트·사용자 3회/10초·세션/JWT 교체와 프로젝트 위조 우회 차단', async () => {
    const a = await project(), b = await project();
    const fa = (await create(a)).body.data.id, fb = (await create(b)).body.data.id;
    const base = await serve({ RATE_LIMIT_USER_MAX: '3' });
    assert.equal((await request(base, `/feedback?project_key=${a.key}`, 'GET', undefined, admin)).status, 200);
    assert.equal((await request(base, `/projects/${a.key}/members`, 'GET', undefined, admin)).status, 200);
    assert.equal((await request(base, `/feedback/${fa}/comments?project_key=${b.key}`, 'GET', undefined, admin)).status, 200);
    const anotherSession = await login();
    assert.equal((await request(base, `/feedback/${fa}?project_key=${b.key}`, 'GET', undefined, { ...anotherSession, 'X-Project-ID': b.id })).status, 429);
    assert.equal((await request(base, `/feedback/${fb}`, 'GET', undefined, admin)).status, 200);
    assert.equal((await request(base, '/feedback', 'GET', undefined, admin)).status, 429);
    assert.equal((await request(base, `/feedback/${fa}`, 'GET', undefined, member)).status, 200);
    const jwtBase = await serve({ RATE_LIMIT_USER_MAX: '3' });
    const bearer = async (sub: string) => {
      const now = Math.floor(Date.now() / 1000);
      const token = await new SignJWT({ iss: a.key, aud: 'feedback-hub', sub, iat: now, exp: now + 300, project_key: a.key, jti: randomUUID() }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret));
      return { Authorization: 'Bearer ' + token };
    };
    for (let index = 0; index < 3; index++) assert.equal((await request(jwtBase, '/notifications/unread-count', 'GET', undefined, await bearer('same-requester'))).status, 200);
    assert.equal((await request(jwtBase, '/notifications/unread-count', 'GET', undefined, await bearer('same-requester'))).status, 429);
    assert.equal((await request(jwtBase, '/notifications/unread-count', 'GET', undefined, await bearer('other-requester'))).status, 200);
    checks.push('Project+user 3/10: independent projects/users, aggregate queries charged to all projects, cookie/JWT refresh cannot reset');
  });

  await t.test('댓글 응답 유실 후 재전송·본문 충돌·작성자/객체 권한 격리', async () => {
    const p = await project(), id = (await create(p)).body.data.id, key = randomUUID();
    const body = { client_submission_id: key, content: 'test-only lost response', mentioned_user_ids: [users[1].id] };
    const dropBase = await serve({}, pools[0], true);
    await assert.rejects(comment(dropBase, id, body, { ...admin, 'X-Test-Drop-After-Commit': 'true' }), TypeError);
    const retry = await comment(bases[1], id, body);
    assert.equal(retry.status, 200);
    const saved = retry.body.data.id;
    for (const change of [{ content: 'different' }, { visibility: 'internal' }, { mentioned_user_ids: [] }]) assert.equal((await comment(bases[0], id, { ...body, ...change })).status, 409);
    assert.equal((await comment(bases[0], id, { ...body, client_submission_id: 'invalid' })).status, 400);
    const counts = (await owner.query(`SELECT (SELECT count(*) FROM feedback_comments WHERE feedback_id=$1)::int AS comments,
      (SELECT count(*) FROM feedback_mentions WHERE comment_id=$2)::int AS mentions,
      (SELECT count(*) FROM notifications WHERE comment_id=$2)::int AS notifications`, [id, saved])).rows[0];
    assert.deepEqual(counts, { comments: 1, mentions: 1, notifications: 1 });
    assert.equal((await comment(bases[0], id, body, outsider)).status, 404);
    assert.equal((await comment(bases[0], id, { ...body, mentioned_user_ids: [] }, member)).status, 201);
    const otherId = (await create(p)).body.data.id;
    assert.equal((await comment(bases[0], otherId, body)).status, 201);
    checks.push('Response destroyed after DB commit: retry 200, one comment/mention/notification, conflicts 409 and cross-user/object isolation');
  });

  await t.test('두 API 서버의 동시 댓글 12건이 하나로 수렴', async () => {
    const p = await project(), id = (await create(p)).body.data.id, key = randomUUID();
    const body = { client_submission_id: key, content: 'test-only concurrent', mentioned_user_ids: [users[1].id, users[1].id] };
    const results = await Promise.all(Array.from({ length: 12 }, (_, index) => comment(bases[index % 2], id, body)));
    assert.equal(results.filter(result => result.status === 201).length, 1);
    assert.equal(results.filter(result => result.status === 200).length, 11);
    assert.equal(new Set(results.map(result => result.body.data.id)).size, 1);
    const normalized = await comment(bases[0], id, { ...body, mentioned_user_ids: [users[1].id] });
    assert.equal(normalized.status, 200);
    const counts = (await owner.query(`SELECT (SELECT count(*) FROM feedback_comments WHERE feedback_id=$1)::int AS comments,
      (SELECT count(*) FROM feedback_mentions WHERE comment_id=$2)::int AS mentions,
      (SELECT count(*) FROM notifications WHERE comment_id=$2)::int AS notifications`, [id, normalized.body.data.id])).rows[0];
    assert.deepEqual(counts, { comments: 1, mentions: 1, notifications: 1 });
    checks.push('Two real pools/servers, 12 concurrent comments: 1 created + 11 reused, one notification and normalized mention IDs');
  });

  await t.test('알림 실패 시 댓글·멘션·재시도 ID 롤백과 동일 키 재시도', async () => {
    const p = await project(), id = (await create(p)).body.data.id, key = randomUUID();
    const body = { content: 'test-only rollback', mentioned_user_ids: [users[1].id], client_submission_id: key };
    let injected = false;
    const faulty = {
      query: pools[0].query.bind(pools[0]),
      async connect() {
        const client = await pools[0].connect();
        return {
          query(sql: string, values?: unknown[]) {
            if (!injected && sql.includes('INSERT INTO notifications')) { injected = true; throw new Error('TEST_NOTIFICATION_FAILURE'); }
            return client.query(sql, values);
          }, release: () => client.release()
        };
      }
    } as unknown as pg.Pool;
    const base = await serve({}, faulty);
    assert.equal((await comment(base, id, body)).status, 500);
    assert.equal(injected, true);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM feedback_comments WHERE feedback_id=$1', [id])).rows[0].n, 0);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM notifications WHERE feedback_id=$1', [id])).rows[0].n, 0);
    const result = await comment(bases[1], id, body);
    assert.equal(result.status, 201);
    assert.equal((await comment(base, id, body)).status, 200);
    checks.push('One notification fault injected before SQL send on a real runtime transaction: comment/key/mentions/notifications rolled back, retry creates once');
  });

  await t.test('1MiB UTF-8 본문 경계·중복 재시도·프로젝트 격리와 재요청 원자성', async () => {
    const p = await project(), id = (await create(p)).body.data.id;
    await pad(p, 6);
    const body = { client_submission_id: randomUUID(), content: '가나' };
    assert.equal((await comment(bases[0], id, body)).status, 201);
    assert.equal(await usage(p.id), 1048576);
    assert.equal((await comment(bases[1], id, body)).status, 200);
    assert.equal((await comment(bases[0], id, { client_submission_id: randomUUID(), content: 'x', visibility: 'internal' })).status, 413);
    const before = (await owner.query('SELECT count(*)::int AS n FROM feedback WHERE project_id=$1', [p.id])).rows[0].n;
    assert.equal((await create(p, 'x')).status, 413);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM feedback WHERE project_id=$1', [p.id])).rows[0].n, before);
    await owner.query("UPDATE feedback SET status='done' WHERE id=$1", [id]);
    assert.equal((await request(bases[0], `/feedback/${id}/re-request`, 'POST', { expected_version: 1, content: 'x' }, admin)).status, 413);
    assert.equal((await owner.query('SELECT version FROM feedback WHERE id=$1', [id])).rows[0].version, 1);
    assert.equal((await request(bases[0], `/feedback/${id}/re-request`, 'POST', { expected_version: 1 }, admin)).status, 200);
    const other = await project(), otherId = (await create(other)).body.data.id;
    assert.equal((await comment(bases[0], otherId, { content: 'still available', client_submission_id: randomUUID() })).status, 201);
    checks.push('1MiB UTF-8 feedback/comment storage: exact boundary, internal text, failed create rollback, re-request rollback and separate project unaffected');
  });

  await t.test('동시 파일 업로드 한도·내부 첨부 합산·기존 파일과 다운로드 보존', async () => {
    const p = await project(), ids = [(await create(p)).body.data.id, (await create(p)).body.data.id];
    await pad(p, png.length);
    const results = await Promise.all(ids.map((id, index) => upload(bases[index], id, '&visibility=internal')));
    assert.deepEqual(results.map(result => result.status).sort(), [201, 413]);
    const index = results.findIndex(result => result.status === 201), asset = (await results[index].json()).data;
    assert.equal(await usage(p.id), 1048576);
    assert.equal((await upload(bases[0], ids[index], '&visibility=internal')).status, 200);
    const download = await fetch(`${bases[1]}/api/v1/feedback/${ids[index]}/assets/${asset.id}`, { headers: admin });
    assert.equal(download.status, 200);
    assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'), asset.sha256);
    checks.push('Two real pools: concurrent internal image writes yield 201/413, exact bytes, duplicate reuse and retained download SHA-256');
  });

  await t.test('DOM·HTML 공동 한도와 두 번째 파일 실패 시 신규 자료만 롤백', async () => {
    const dom = { type: 0, childNodes: [{ type: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, textContent: 'test-only static snapshot' }] }] };
    const safe = sanitizeSnapshot(dom), domBytes = Buffer.byteLength(JSON.stringify(safe)), htmlBytes = Buffer.byteLength(snapshotHtml(safe));
    for (const fits of [false, true]) {
      const p = await project(), id = (await create(p)).body.data.id;
      await pad(p, fits ? domBytes + htmlBytes : domBytes);
      const result = await request(bases[0], `/feedback/${id}/snapshots`, 'POST', { reviewed: true, dom }, admin);
      assert.equal(result.status, fits ? 201 : 413);
      const counts = (await owner.query(`SELECT (SELECT count(*) FROM feedback_assets WHERE feedback_id=$1)::int AS assets,
        (SELECT count(*) FROM feedback_snapshots WHERE feedback_id=$1)::int AS snapshots`, [id])).rows[0];
      assert.deepEqual(counts, fits ? { assets: 2, snapshots: 1 } : { assets: 0, snapshots: 0 });
      if (fits) assert.equal(await usage(p.id), 1048576);
      else assert.deepEqual(await readdir(resolve(storage, id)), []);
    }
    checks.push('DOM and generated HTML both counted: exact fit succeeds, HTML overflow rolls back DOM metadata and only new files');
  });

  await t.test('피드백·댓글·파일 간 동시 쓰기의 공통 프로젝트 한도', async () => {
    for (const kind of ['feedback', 'comment']) {
      const p = await project(), id = (await create(p)).body.data.id, otherId = (await create(p)).body.data.id;
      await pad(p, png.length);
      const text = 'test-only concurrent text';
      const results = await Promise.all([
        upload(bases[0], id),
        kind === 'feedback' ? create(p, text, bases[1]) : comment(bases[1], otherId, { content: text, client_submission_id: randomUUID() })
      ]);
      assert.deepEqual(results.map(result => result.status).sort(), [201, 413]);
      assert.equal(await usage(p.id), 1048576 - png.length + (results[0].status === 201 ? png.length : Buffer.byteLength(text)));
    }
    checks.push('Concurrent file versus feedback/comment writes share one DB project lock and cannot exceed 1MiB');
  });

  await t.test('기존 인증·권한·입력·로그아웃 재사용 차단 유지', async () => {
    assert.equal((await request(bases[0], '/projects')).status, 401);
    const p = await project(), id = (await create(p)).body.data.id;
    assert.equal((await comment(bases[0], id, { content: 'no csrf' }, { Cookie: admin.Cookie })).status, 403);
    assert.equal((await comment(bases[0], id, { content: 'x', mentioned_user_ids: [users[2].id], client_submission_id: randomUUID() })).status, 400);
    assert.equal((await request(bases[0], `/feedback/${id}`, 'GET', undefined, outsider)).status, 404);
    assert.equal((await request(bases[0], '/auth/logout', 'POST', {}, member)).status, 200);
    assert.equal((await request(bases[0], '/auth/me', 'GET', undefined, member)).status, 401);
    checks.push('Anonymous 401, CSRF 403, invalid mentions 400, other project 404 and revoked cookie 401');
  });
  assert.equal(checks.length, 10);
  await writeFile(storage + '/result.json', JSON.stringify({ passed: true, database, checks, roles, differentBackendConnections: true, backendConnections: backendPids.length, fixtureStorage: storage, retainedFixtures: true, sourceBusinessDataChanged: false, valuesPrinted: false }, null, 2));
});
