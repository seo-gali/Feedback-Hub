import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { basename } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import pg from 'pg';
import { hash, argon2id } from 'argon2';
import { SignJWT } from 'jose';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../apps/api/src/app.js';
import { assertRuntimeDatabaseRole } from '../apps/api/src/db.js';
import { regressionTestEnv } from './helpers/operational-env.js';
import { readAdminAssets } from './helpers/admin-assets.js';

const run = promisify(execFile);
const fixture = '통합 관리 테스트';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

test('구 데이터 마이그레이션부터 브라우저·Codex·Rust까지 프로젝트 통합 흐름', async (t) => {
  const isolatedUrl = new URL(process.env.HUB_INTEGRATION_TEST_OWNER_URL!);
  assert.ok(isolatedUrl.hostname === '127.0.0.1' && isolatedUrl.port && isolatedUrl.pathname === '/postgres' && isolatedUrl.username === 'integration_owner');
  const source = process.env.HUB_INTEGRATION_CODEX_SESSION!;
  const rust = process.env.HUB_INTEGRATION_RUST_EXE!;
  const curl = process.env.HUB_INTEGRATION_CURL_EXE!;
  const browserPath = process.env.HUB_INTEGRATION_BROWSER!;
  const owner = new pg.Pool({ connectionString: isolatedUrl.href });
  t.after(() => owner.end());
  const suffix = randomBytes(6).toString('hex'), user = `hub_test_${suffix}`, db = `hub_integration_${suffix}`;
  const dbPassword = randomBytes(24).toString('hex'), loginPassword = randomBytes(24).toString('hex');
  await owner.query(`CREATE DATABASE ${db}`);
  await owner.query(`DO $$ BEGIN CREATE ROLE feedback_hub_runtime NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  await owner.query(`CREATE ROLE ${user} LOGIN PASSWORD '${dbPassword}' IN ROLE feedback_hub_runtime`);
  isolatedUrl.pathname = `/${db}`;
  const setup = new pg.Pool({ connectionString: isolatedUrl.href });
  t.after(() => setup.end());
  await setup.query('CREATE TABLE schema_migrations(name TEXT PRIMARY KEY,applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const file of (await readdir('apps/api/sql')).filter((name) => /^00[1-4]_.+\.sql$/.test(name)).sort()) {
    await setup.query(await readFile(`apps/api/sql/${file}`, 'utf8'));
    await setup.query('INSERT INTO schema_migrations(name) VALUES($1)', [file]);
  }
  const passwordHash = await hash(loginPassword, { type: argon2id });
  const users = [];
  for (const name of ['admin', 'member', 'outsider']) {
    const { rows: [row] } = await setup.query('INSERT INTO users(external_subject,display_name) VALUES($1,$1) RETURNING id', [name]);
    await setup.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [row.id, name, passwordHash]);
    users.push(row.id);
  }
  const { rows: [legacy] } = await setup.query("INSERT INTO projects(project_key,name) VALUES('legacy-web','기존 웹 프로젝트') RETURNING id");
  const { rows: [other] } = await setup.query("INSERT INTO projects(project_key,name) VALUES('hidden-project','비소속 프로젝트') RETURNING id");
  await setup.query("INSERT INTO project_members VALUES ($1,$2,'admin'),($1,$3,'member'),($4,$5,'admin')", [legacy.id, users[0], users[1], other.id, users[2]]);
  const { rows: [original] } = await setup.query(`INSERT INTO feedback(project_id,requester_id,kind,title,content,page_path)
    VALUES($1,$2,'bug','기존 피드백','보존 확인','/original') RETURNING id`, [legacy.id, users[0]]);
  const migration = await run(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'apps/api/scripts/migrate.ts'], {
    env: { ...process.env, MAINTENANCE_DATABASE_URL: isolatedUrl.href }
  }).catch(() => { throw new Error('실제 마이그레이션 명령 실패'); });
  assert.ok(migration.stdout.includes('Applied: 005_project_integration.sql'));
  const roleSql = await readFile('docs/security/database-role-review.sql', 'utf8');
  await setup.query(roleSql.slice(roleSql.indexOf('GRANT USAGE ON SCHEMA'), roleSql.lastIndexOf('COMMIT;')));
  isolatedUrl.username = user; isolatedUrl.password = dbPassword;
  const runtime = new pg.Pool({ connectionString: isolatedUrl.href });
  t.after(() => runtime.end());
  await assertRuntimeDatabaseRole(runtime);
  await assert.rejects(runtime.query("INSERT INTO projects(project_key,name) VALUES('unauthorized','unauthorized')"), { code: '42501' });
  await assert.rejects(runtime.query('UPDATE project_members SET role=role'), { code: '42501' });
  await assert.rejects(runtime.query("UPDATE projects SET project_key='unauthorized'"), { code: '42501' });
  t.diagnostic('005 실제 CLI 적용 및 런타임 계정의 직접 권한 확대 차단');

  const secret = randomBytes(32).toString('hex');
  const assets = await readAdminAssets();
  const adminHost = createServer((req, res) => {
    const asset = assets.get(req.url!);
    if (!asset) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', asset.type); res.end(asset.bytes);
  });
  const adminOrigin = await listen(adminHost);
  const api = createApp(runtime, { allowedOrigins: [adminOrigin], secureCookies: false }, {
    ...regressionTestEnv, PRIVATE_STORAGE_DIR: `.local/project-integration-e2e-${suffix}`, FEEDBACK_INTEGRATION_SECRET_TEST: secret
  });
  const apiHost = createServer(api); const apiOrigin = await listen(apiHost);
  t.after(async () => { await Promise.all([adminHost, apiHost].map((host) => new Promise<void>((resolve) => {
    host.close(() => resolve()); host.closeAllConnections();
  }))); });
  const request = (path: string, method = 'GET', headers: Record<string, string> = {}, body?: unknown) =>
    fetch(`${apiOrigin}/api/v1${path}`, { method, headers: { Origin: adminOrigin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
  const login = async (loginName: string) => {
    const result = await request('/auth/login', 'POST', {}, { login_name: loginName, password: loginPassword });
    assert.equal(result.status, 200);
    return { Cookie: result.headers.getSetCookie()[0].split(';')[0], 'X-CSRF-Token': (await result.json()).data.csrf_token as string };
  };
  const admin = await login('admin'), member = await login('member'), outsider = await login('outsider');
  const dashboard = '/projects?view=dashboard';
  assert.equal((await request(dashboard)).status, 401);
  const { data: [preserved] } = await (await request(dashboard, 'GET', admin)).json();
  assert.equal(preserved.project_type, 'web'); assert.equal(preserved.feedback_counts.received, 1);
  const { data: previous } = await (await request(`/feedback/${original.id}`, 'GET', admin)).json();
  assert.equal(previous.content, '보존 확인'); assert.equal(previous.context.path, '/original');
  assert.equal((await request('/projects', 'POST', member, { project_key: 'forbidden-project', name: fixture, project_type: 'cli' })).status, 403);
  assert.equal((await request('/projects/legacy-web', 'PATCH', member, {})).status, 403);
  assert.equal((await request('/projects/legacy-web/development-sessions', 'GET', outsider)).status, 403);
  t.diagnostic('기존 프로젝트·피드백 보존과 권한 검사');

  const descriptions = ['첫 번째 편집', '두 번째 편집'];
  const edits = await Promise.all(descriptions.map(description => request('/projects/legacy-web', 'PATCH', admin, {
    name: preserved.name, project_type: preserved.project_type, expected_version: preserved.profile_version, description
  })));
  assert.deepEqual(edits.map(response => response.status).sort(), [200, 409]);
  const { data: [updated] } = await (await request('/projects?q=legacy-web', 'GET', admin)).json();
  assert.equal(updated.profile_version, preserved.profile_version + 1);
  assert.equal(updated.description, descriptions[edits.findIndex(response => response.ok)]);
  t.diagnostic('같은 버전의 동시 수정 중 한 건만 저장되고 검색에 반영됨');

  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const publicApi = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
  assert.ok(publicApi.startsWith('http://127.0.0.1:'));
  t.diagnostic('실제 브라우저 실행');
  await page.route(`${publicApi}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(publicApi, apiOrigin) }));
  await page.goto(`${adminOrigin}/admin#projects`);
  await page.getByLabel('로그인 이름').fill('admin'); await page.getByLabel('비밀번호').fill(loginPassword);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByText('기존 웹 프로젝트', { exact: true }).first()).toBeVisible();
  const key = 'desktop-e2e';
  await page.getByRole('button', { name: '프로젝트 등록', exact: true }).click();
  await page.getByLabel('프로젝트 키').fill(key); await page.getByLabel('프로젝트명').fill(fixture);
  await page.getByLabel('프로젝트 유형').selectOption('desktop');
  await page.getByLabel('기술 스택 (줄마다 하나)').fill('Rust');
  await page.getByLabel('AI 개발 도구 (줄마다 하나)').fill('Codex');
  await page.getByLabel('Git 저장소 주소').fill('git@example.test:sample/desktop.git');
  await page.getByRole('button', { name: '개발 환경 추가' }).click();
  await page.getByLabel('개발 PC').fill('격리 개발 PC'); await page.getByLabel('로컬 디렉터리').fill('D:\\work\\desktop');
  await page.getByRole('button', { name: '프로젝트 저장' }).click();
  await expect(page.getByRole('heading', { name: fixture })).toBeVisible();
  await page.getByRole('button', { name: '프로젝트 수정' }).click(); await page.getByLabel('설명', { exact: true }).fill('검색 가능한 통합 프로젝트');
  await page.getByRole('button', { name: '프로젝트 저장' }).click();
  await expect(page.getByText('검색 가능한 통합 프로젝트')).toBeVisible();
  await page.getByLabel('프로젝트 검색').fill('검색 가능한');
  await expect(page.getByRole('region', { name: '프로젝트 목록' }).getByRole('button')).toHaveCount(1);
  assert.equal((await request(`${dashboard}&q=검색`, 'GET', outsider).then((res) => res.json())).data.length, 0);
  assert.equal((await request(`/projects/${key}`, 'PATCH', admin, { name: fixture, project_type: 'desktop', expected_version: 1 })).status, 409);
  t.diagnostic('브라우저 등록·수정·검색·개발 환경 표시 및 멤버·타 프로젝트 격리');

  const importerEnv = { ...process.env, FEEDBACK_ACTIVITY_API_ORIGIN: apiOrigin, FEEDBACK_ACTIVITY_ADMIN_ORIGIN: adminOrigin,
    FEEDBACK_ACTIVITY_LOGIN_NAME: 'admin', FEEDBACK_ACTIVITY_PASSWORD: loginPassword };
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await run(process.execPath, ['scripts/link-codex-session.mjs', key, source], { env: importerEnv }).catch(() => { throw new Error('실제 Codex 세션 등록 실패'); });
    assert.ok(result.stdout.includes('로그아웃 확인'));
  }
  const sessions = `/projects/${key}/development-sessions`;
  const { data: report } = await (await request(sessions, 'GET', admin)).json();
  assert.equal(report.length, 1); assert.equal(report[0].tool, 'Codex');
  if (basename(source).startsWith('rollout-')) assert.ok(basename(source, '.jsonl').endsWith(report[0].session_id));
  assert.equal((await request(sessions, 'POST', admin, { ...report[0], prompt: '수집 금지 필드' })).status, 400);
  assert.equal((await request(sessions, 'POST', outsider, report[0])).status, 403);
  assert.equal((await request(sessions, 'POST', admin, { ...report[0], tool: 'test-only-second-agent', session_id: 'test-only-secondary' })).status, 200);
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(page.getByText(report[0].session_id, { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 720 });
  t.diagnostic('실제 Codex 세션, 재등록 병합, 복수 도구 구조 및 비허용 필드 차단');

  const { data: [project] } = await (await request(`${dashboard}&q=${key}`, 'GET', admin)).json();
  await setup.query(`INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name)
    VALUES($1,'native-test','native-test','feedback-hub','FEEDBACK_INTEGRATION_SECRET_TEST')`, [project.id]);
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({ project_key: key, iss: 'native-test', aud: 'feedback-hub', sub: 'integration-test', iat: now, exp: now + 300 })
    .setProtectedHeader({ alg: 'HS256' }).sign(Buffer.from(secret));
  const bearer = { Authorization: `Bearer ${jwt}` };
  const title = 'Rust 네이티브 접수', submission = randomUUID();
  for (const status of [201, 200]) {
    const native = await run(rust, [], { env: { ...process.env, HUB_NATIVE_API_ORIGIN: apiOrigin, HUB_NATIVE_CURL: curl,
      HUB_NATIVE_BEARER_TOKEN: jwt, HUB_NATIVE_PROJECT_KEY: key, HUB_NATIVE_SUBMISSION_ID: submission,
      HUB_NATIVE_TITLE: title, HUB_NATIVE_APP_VERSION: '2.7.1', HUB_NATIVE_ERROR: '검토한 오류 설명' } }).catch(() => { throw new Error('컴파일한 Rust 호출 실패'); });
    assert.ok(native.stdout.includes(String(status)));
  }
  const { data: nativeList } = await (await request(`/feedback?project_key=${key}`, 'GET', bearer)).json();
  assert.equal(nativeList.total, 1);
  const native = nativeList.items[0], upload = `/feedback/${native.id}/assets?filename=reviewed.txt`;
  assert.equal(native.context.source, 'native'); assert.equal(native.context.path, null); assert.equal(native.context.app_version, '2.7.1');
  assert.equal((await request(`/feedback/${native.id}`, 'GET', outsider)).status, 404);
  assert.equal((await request(`/feedback/${native.id}/handoff.zip`, 'GET', bearer)).status, 403);
  assert.equal((await fetch(`${apiOrigin}/api/v1${upload}`, { method: 'POST', headers: { ...bearer, 'Content-Type': 'text/plain' }, body: '미검토 오류' })).status, 400);
  const textUpload = await fetch(`${apiOrigin}/api/v1${upload}`, { method: 'POST', headers: { ...bearer, 'Content-Type': 'text/plain', 'X-Feedback-Reviewed': 'true' }, body: '검토 완료\n오류 설명' });
  assert.equal(textUpload.status, 201);
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  const imageUpload = await fetch(`${apiOrigin}/api/v1/feedback/${native.id}/assets?filename=screen.png`, { method: 'POST',
    headers: { ...bearer, 'Content-Type': 'image/png', 'X-Feedback-Reviewed': 'true' }, body: new Uint8Array(Buffer.from(png, 'base64')) });
  assert.equal(imageUpload.status, 201);
  const image = (await imageUpload.json()).data;
  assert.equal((await request(`/feedback/${native.id}/snapshots`, 'POST', bearer, { reviewed: true, image_asset_id: image.id })).status, 201);
  const detail = (await (await request(`/feedback/${native.id}`, 'GET', bearer)).json()).data;
  assert.equal(detail.snapshots[0].has_image, true);
  assert.equal(detail.snapshots[0].has_dom, false);
  assert.equal(detail.snapshots[0].has_html, false);
  const web = await request('/feedback', 'POST', bearer, { project_key: key, client_submission_id: randomUUID(), kind: 'bug', title: '웹 공통 접수', content: '웹 호환성', context: { path: '/widget' } });
  assert.equal(web.status, 201);
  const zip = await request(`/feedback/${native.id}/handoff.zip`, 'GET', admin);
  assert.equal(zip.status, 200);
  const zipBytes = Buffer.from(await zip.arrayBuffer());
  assert.equal(createHash('sha256').update(zipBytes).digest('hex'), zip.headers.get('X-Content-SHA256'));
  assert.ok(zipBytes.includes(Buffer.from('검토 완료\n오류 설명')));
  await page.getByRole('button', { name: '피드백 보기' }).click();
  await expect(page.getByRole('button', { name: /웹 공통 접수/ })).toBeVisible();
  await page.getByRole('button', { name: /Rust 네이티브 접수/ }).click();
  await expect(page.getByText('2.7.1', { exact: true })).toBeVisible(); await page.getByRole('tab', { name: /^자료/ }).click(); await expect(page.getByText('reviewed.txt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '이미지 보기' }).first().click();
  await expect(page.getByAltText('저장 당시 화면 자료')).toBeVisible();
  await page.locator('.assignment-form select').first().selectOption('review');
  await page.getByRole('button', { name: '변경 저장' }).click();
  await expect(page.locator('.feedback-status')).toContainText('검토 중');
  t.diagnostic('Rust HTTP 201·200, 네이티브/웹 동일 보드, 스크린샷·텍스트 첨부 및 ZIP 해시');
});
