import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../apps/api/src/app.js';
import { connectProject } from '../apps/api/src/connect.js';
import { isolatedApi } from './helpers/isolated-api.js';
import { regressionTestEnv } from './helpers/operational-env.js';

const listen = async (server: Server) => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return `http://127.0.0.1:${(server.address() as { port: number }).port}`; };

test('스킬 설치부터 다른 프로젝트의 접수까지', async (t) => {
  const f = await isolatedApi(t), key = `connect-${randomUUID()}`;
  const target = resolve(process.env.HUB_TEST_TEMP ?? '.local', key), hubEnv = join(target, 'hub.env');
  await mkdir(target, { recursive: true });
  t.after(() => rm(target, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: target, windowsHide: true });
  await writeFile(hubEnv, 'API_PORT=4000\r\nKEEP=1');
  const connect = () => connectProject(f.database as never, { key, name: '연동 확인', target, hubEnv, admin: f.admin.loginName });

  await assert.rejects(connect(), /gitignore/);
  assert.equal((await f.client.query('SELECT 1 FROM projects WHERE project_key=$1', [key])).rowCount, 0);
  await writeFile(join(target, '.gitignore'), '.env\n'); await writeFile(join(target, '.env'), 'OWN=keep\n');
  const first = await connect(), saved = await readFile(hubEnv, 'utf8'), env = parseEnv(await readFile(join(target, '.env'), 'utf8'));
  assert.equal(first.created, true); assert.equal(env.OWN, 'keep'); assert.equal(env.FEEDBACK_HUB_PROJECT, key);
  assert.match(saved, /^API_PORT=4000\r\nKEEP=1\r\nFEEDBACK_INTEGRATION_SECRET_\w+=[0-9a-f]{96}\r\n$/);
  assert.deepEqual(await connect(), { ...first, created: false, reused: true });
  assert.equal(await readFile(hubEnv, 'utf8'), saved);

  const install = () => execFileSync(process.execPath, ['scripts/install-skill.mjs', target], { encoding: 'utf8', windowsHide: true });
  install(); install();
  const skill = join(target, '.claude/skills/connect-feedback-hub'), hub = JSON.parse(await readFile(join(skill, 'hub.json'), 'utf8'));
  assert.equal(createHash('sha256').update(await readFile(join(skill, 'assets', hub.sdk))).digest('hex'), hub.sha256);

  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=true', ...args], { cwd: target, windowsHide: true, stdio: 'pipe' });
  const installed = `.claude/skills/connect-feedback-hub/assets/${hub.sdk}`;
  git('add', '.claude'); await rm(join(target, installed)); git('checkout', '--', installed);
  assert.equal(createHash('sha256').update(await readFile(join(target, installed))).digest('hex'), hub.sha256);

  const api = createServer(createApp(f.database as never, { allowedOrigins: ['http://127.0.0.1:5174'], secureCookies: false },
    { ...regressionTestEnv, PRIVATE_STORAGE_DIR: f.storageDirectory, [first.secretName]: env.FEEDBACK_HUB_SECRET }));
  const address = await listen(api);
  const { feedbackHub, feedbackHandler } = await import(pathToFileURL(join(skill, 'assets/feedback-hub.mjs')).href);
  const page = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>예시</title><button id="a">가</button><button id="b">나</button><button id="out">로그아웃</button><button id="move">화면 이동</button>
    <script type="module" src="/main.js"></script>`;
  const main = `import { startFeedback, updateFeedback, stopFeedback } from '/assets/feedback-widget.js';
    const enter = async (id) => { document.cookie = 'user=' + id + ';path=/'; document.body.dataset.ready = await startFeedback({ screenId: 'home', appVersion: '1.0.0' }); };
    a.onclick = () => enter('a'); b.onclick = () => enter('b'); move.onclick = () => updateFeedback({ screenId: 'detail' });
    out.onclick = () => { document.cookie = 'user=;max-age=0;path=/'; stopFeedback(); };`;
  const handler = feedbackHandler(feedbackHub({ ...env, FEEDBACK_HUB_URL: address }), async (req: { headers: { cookie?: string } }) => {
    const id = /(?:^|; )user=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    return id && { id };
  });
  const host = createServer((req, res) => handler(req, res, async () => {
    const path = new URL(req.url!, 'http://localhost').pathname;
    if (path === '/') { res.setHeader('Content-Type', 'text/html'); res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:"); return res.end(page); }
    res.setHeader('Content-Type', 'text/javascript');
    if (path === '/main.js') return res.end(main);
    if (path.startsWith('/assets/feedback-')) return res.end(await readFile(join(skill, path)));
    res.statusCode = 404; res.end();
  }));
  const origin = await listen(host);
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  t.after(async () => { await browser.close(); host.close(); api.close(); });

  const view = await browser.newPage(); view.setDefaultTimeout(8000);
  const launcher = view.getByRole('button', { name: '피드백', exact: true });
  await view.goto(origin); await view.locator('#a').click(); await launcher.waitFor(); await view.locator('#move').click(); await launcher.click();
  await view.locator('feedback-hub-root [name=title]').fill('다른 프로젝트에서 보낸 글'); await view.locator('feedback-hub-root [name=content]').fill('연동 확인 내용');
  await view.locator('feedback-hub-root form [type=submit]').click(); await view.locator('feedback-hub-root [data-action=send]').click();
  await expect.poll(async () => (await f.client.query('SELECT count(*)::int AS n FROM feedback f JOIN projects p ON p.id=f.project_id WHERE p.project_key=$1', [key])).rows[0].n).toBe(1);
  const { rows: [row] } = await f.client.query('SELECT f.title,f.screen_id FROM feedback f JOIN projects p ON p.id=f.project_id WHERE p.project_key=$1', [key]);
  assert.equal(row.title, '다른 프로젝트에서 보낸 글'); assert.equal(row.screen_id, 'detail');

  await view.locator('#out').click(); await expect(view.locator('feedback-hub-root')).toHaveCount(0);
  const call = (path: string, init?: RequestInit) => view.evaluate(async ({ path, init }) => { const r = await fetch(path, init); return { status: r.status, body: await r.json() }; }, { path, init });
  assert.equal((await call('/api/feedback-token')).status, 401);
  assert.equal((await call('/feedback-api/v1/feedback')).status, 401);
  await view.locator('#b').click(); await launcher.waitFor();
  const token = (await call('/api/feedback-token')).body.token, authorized = { headers: { Authorization: `Bearer ${token}` } };
  const list = await call(`/feedback-api/v1/feedback?project_key=${key}`, authorized);
  assert.equal(list.status, 200); assert.deepEqual(list.body.data.items ?? list.body.data, []);
  for (const path of ['projects', 'auth/me', 'feedback/..%2fprojects']) assert.equal((await call(`/feedback-api/v1/${path}`, authorized)).status, 404);
  api.closeAllConnections(); api.close();
  assert.equal((await call('/feedback-api/v1/feedback', authorized)).status, 503);
});
