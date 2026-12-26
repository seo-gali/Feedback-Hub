import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { isolatedApi } from './helpers/isolated-api.js';
import { readAdminAssets } from './helpers/admin-assets.js';
import { readArchive, sha256 } from './helpers/archive.js';

test('작업 10 Hub 전체 업무 E2E·실제 빌드·복수 계정/프로젝트 격리', async (t) => {
  const assets = await readAdminAssets(), sdk = await readFile('packages/widget/dist/widget.iife.js'), setup = await readFile('tests/fixtures/widget-browser-setup.js', 'utf8');
  const host = createServer((req, res) => {
    const path = new URL(req.url!, 'http://127.0.0.1').pathname;
    res.setHeader('Cache-Control', 'no-store');
    const asset = assets.get(path);
    if (asset) { res.setHeader('Content-Type', asset.type); return res.end(asset.bytes); }
    if (path === '/sdk.js') { res.setHeader('Content-Type', 'application/javascript'); return res.end(sdk); }
    if (path !== '/host') { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><h1>Hub E2E 테스트 호스트</h1><p id="target">테스트 공개 화면</p><div data-feedback-private>test-private-e2e-canary</div><input type="password" value="test-input-e2e-canary">');
  });
  host.listen(0, '127.0.0.1'); await once(host, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => host.close((error) => error ? reject(error) : resolve())));
  const origin = `http://127.0.0.1:${(host.address() as { port: number }).port}`, f = await isolatedApi(t, origin);
  const token = await f.bearer(), owner = { Authorization: `Bearer ${token}` };
  const title = `e2e-${randomUUID()}`, privateComment = `test-internal-e2e-${randomUUID()}`, publicComment = `test-public-e2e-${randomUUID()}`;
  const otherCreated = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${await f.bearer(f.b)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ project_key: f.b.key, kind: 'bug', title: `project-b-${randomUUID()}`, content: 'other project fixture', client_submission_id: randomUUID(), context: { path: '/other' } }) });
  assert.equal(otherCreated.response.status, 201);
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const contexts: BrowserContext[] = [];
  let stage = 'setup';
  try {
    const publicApi = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(publicApi).hostname));
    const adminPage = async (user: typeof f.admin) => {
      const context = await browser.newContext(); contexts.push(context);
      const page = await context.newPage(); page.setDefaultTimeout(10000);
      await page.route(`${publicApi}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(publicApi, f.apiOrigin) }));
      await page.goto(`${origin}/admin`);
      await page.locator('[name=login_name]').fill(user.loginName); await page.locator('[name=password]').fill(f.password); await page.locator('form').getByRole('button').click();
      await page.locator('.feedback-board').waitFor(); return page;
    };
    const probe = (page: Page, path: string, method = 'GET', body?: unknown) => page.evaluate(async (input) => {
      const headers: Record<string, string> = {};
      if (input.method !== 'GET') {
        const me = await fetch(`${input.base}/auth/me`, { credentials: 'include' }).then((response) => response.json());
        headers['X-CSRF-Token'] = me.data.csrf_token; headers['Content-Type'] = 'application/json';
      }
      return (await fetch(`${input.base}${input.path}`, { method: input.method, credentials: 'include', headers, ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }) })).status;
    }, { base: `${publicApi}/api/v1`, path, method, body });
    stage = 'widget-create-capture';
    const widgetContext = await browser.newContext(); contexts.push(widgetContext);
    const page = await widgetContext.newPage(); page.setDefaultTimeout(10000);
    await page.goto(`${origin}/host?ignored=test#fragment`); await page.addScriptTag({ url: `${origin}/sdk.js` });
    await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format: 'iife', apiBaseUrl: `${f.apiOrigin}/api/v1`, projectKey: f.a.key, token });
    await page.addScriptTag({ type: 'module', content: setup }); await page.waitForFunction(() => typeof (window as any).mountWidget === 'function'); await page.evaluate(() => (window as any).mountWidget());
    const root = page.locator('feedback-hub-root'); await root.locator('.launcher').click();
    await root.locator('[name=title]').fill(title); await root.locator('[name=content]').fill('E2E original request');
    await root.locator('[data-action=capture]').click(); await root.locator('[data-canvas] canvas').waitFor();
    assert.ok(!(await root.locator('[data-dom]').innerText()).includes('test-private-e2e-canary'));
    await root.locator('[name=reviewed]').check(); await root.locator('form button[type=submit]').click();
    const submitted = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/feedback'));
    await root.locator('[data-action=send]').click(); const created = await submitted; assert.equal(created.status(), 201);
    const id = (await created.json()).data.id;
    await page.waitForFunction(() => !(document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('form') as HTMLFormElement).hidden);
    const original = (await f.request(`/feedback/${id}`, { headers: owner })).body.data;
    assert.equal(original.assets.length, 3); assert.equal(original.snapshots.length, 1); assert.equal(original.snapshots[0].capture_status, 'partial');
    t.diagnostic('접수·실제 이미지/DOM/HTML 저장·민감 영역 제외 확인');

    stage = 'admin-assign-member-role';
    const admin = await adminPage(f.admin), member = await adminPage(f.member), outsider = await adminPage(f.outsider);
    await admin.locator('.feedback-list button').filter({ hasText: title }).click();
    const changeStatus = async (status: string, label: string) => {
      await admin.locator('.assignment-form select').nth(0).selectOption(status);
      if (status === 'review') await admin.locator('.assignment-form select').nth(1).selectOption(f.member.id);
      const response = admin.waitForResponse((item) => item.request().method() === 'PATCH' && new URL(item.url()).pathname.endsWith(`/feedback/${id}`));
      await admin.locator('.assignment-form button').click(); assert.equal((await response).status(), 200);
      await admin.waitForFunction((value) => document.querySelector('.feedback-status')?.textContent?.includes(value), label);
    };
    await changeStatus('review', '검토 중');
    await member.getByRole('button', { name: '새로고침', exact: true }).click(); await member.locator('.feedback-list button').filter({ hasText: title }).click();
    await member.locator('.feedback-detail h2').waitFor(); assert.equal(await member.locator('.assignment-form').count(), 0);
    assert.equal(await probe(member, `/feedback/${id}`, 'PATCH', { expected_version: 2, status: 'progress' }), 403);
    assert.equal(await outsider.locator('.feedback-list button').filter({ hasText: title }).count(), 0);
    await outsider.locator('.feedback-list button').filter({ hasText: otherCreated.body.data.title }).waitFor();

    stage = 'public-internal-mention-notification';
    const form = admin.locator('.comment-form'); await form.locator('textarea').fill(`${publicComment} @${f.member.displayName}`);
    await admin.locator('.mention-options').getByRole('option', { name: f.member.displayName }).click();
    await form.locator('button:not([type])').click(); await admin.locator('.conversation .comment').filter({ hasText: publicComment }).waitFor();
    await admin.locator('.discussion-tabs').getByRole('button', { name: '내부 메모', exact: true }).click(); await form.locator('textarea').fill(privateComment); await form.locator('button:not([type])').click();
    await admin.locator('.conversation .comment').filter({ hasText: privateComment }).waitFor();
    await member.locator('[data-action=notifications]').click(); await member.locator('.notification-panel').getByRole('button', { name: '멘션', exact: true }).click();
    await member.locator('.notification-panel li button').filter({ hasText: publicComment }).click();
    await member.locator('.comment.focused').filter({ hasText: publicComment }).waitFor();
    await root.locator('[data-action=mine]').click(); await root.locator('.mine > .records button').filter({ hasText: title }).click();
    await root.locator('.widget-conversation .comment').filter({ hasText: publicComment }).waitFor();
    assert.ok(!(await root.locator('.widget-conversation').innerText()).includes(privateComment));
    const reply = `requester-e2e-${randomUUID()}`; await root.locator('[name=comment-content]').fill(reply); await root.locator('[name=comment-content]').press('Enter');
    await root.locator('.widget-conversation .comment').filter({ hasText: reply }).waitFor();
    t.diagnostic('관리자/일반 구성원 역할·공개/내부 대화·명시적 멘션·알림 이동/읽음 확인');

    stage = 'done-re-request-history';
    await admin.locator('.discussion-tabs').getByRole('button', { name: '공개 대화', exact: true }).click();
    await changeStatus('progress', '진행 중'); await changeStatus('done', '반영됨');
    assert.equal(await probe(admin, `/feedback/${id}`, 'PATCH', { expected_version: 1, status: 'hold' }), 409);
    await root.locator('[data-action=mine]').click(); await root.locator('.mine > .records button').filter({ hasText: title }).click();
    await root.locator('.re-request-box').waitFor(); await root.locator('[name=re-request-content]').fill('E2E remaining issue');
    const reopened = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/re-request'));
    await root.locator('[data-action=re-request]').click(); assert.equal((await reopened).status(), 200);
    await root.locator('.widget-conversation .comment').filter({ hasText: 'E2E remaining issue' }).waitFor();
    const previous = (await f.request(`/feedback/${id}`, { headers: owner })).body.data;
    assert.equal(previous.status, 're_requested'); assert.equal(previous.version, 5); assert.equal(previous.content, 'E2E original request');
    assert.deepEqual(previous.assets.map((asset: any) => asset.id).sort(), original.assets.map((asset: any) => asset.id).sort()); assert.equal(previous.snapshots[0].id, original.snapshots[0].id);
    const reNotice = (await f.client.query("SELECT id,recipient_id FROM notifications WHERE feedback_id=$1 AND type='re_requested'", [id])).rows[0]; assert.equal(reNotice.recipient_id, f.member.id);
    await admin.getByRole('button', { name: '새로고침', exact: true }).click(); await admin.waitForFunction(() => document.querySelector('.feedback-status')?.textContent?.includes('재요청')); await changeStatus('review', '검토 중');
    t.diagnostic('검토→진행→반영→본인 재요청→재검토·409·이전 자료/댓글 보존 확인');

    stage = 'manual-evidence-real-command';
    const version = execFileSync(process.execPath, ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
    await admin.getByRole('tab', { name: '수정 기록' }).click(); await admin.getByRole('button', { name: '기록 추가' }).click();
    const evidence = admin.locator('.evidence-form'); await evidence.locator('[name=root_cause]').fill('E2E 테스트 작업 기록'); await evidence.locator('[name=change_summary]').fill('Hub 검증 시나리오 수행, 외부 코드 수정 없음');
    await evidence.locator('[name=verification]').fill(`node --version; exit=0; ${version}`);
    const image = original.assets.find((asset: any) => asset.content_type === 'image/png'); await evidence.locator('[name=before-asset-id]').selectOption(image.id);
    await evidence.locator('[name=after-image]').setInputFiles({ name: 'e2e-after.png', mimeType: 'image/png', buffer: await admin.screenshot() });
    await evidence.locator('[name=after-image-reviewed]').check();
    const saved = admin.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/evidence'));
    await evidence.locator('button[type=submit]').click(); assert.equal((await saved).status(), 201); await admin.locator('.evidence-records article').waitFor();
    assert.ok((await admin.locator('.evidence-records').innerText()).includes(version));
    stage = 'zip-extract-verify';
    const zipResponse = admin.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/handoff.zip')), download = admin.waitForEvent('download');
    await admin.locator('.handoff-download').click(); const file = await download; assert.equal(await file.failure(), null);
    const bytes = await readFile((await file.path())!); assert.equal(sha256(bytes), (await zipResponse).headers()['x-content-sha256']);
    const archive = await readArchive(bytes), prefix = `feedback-${id}/`, data = JSON.parse(archive.get(`${prefix}feedback.json`)!.toString());
    assert.equal(data.schema_version, 1); assert.equal(data.feedback.id, id); assert.equal(data.context.path, '/host'); assert.equal(data.assets.length, 3); assert.equal(data.comments.length, 3);
    for (const asset of data.assets) { const file = archive.get(`${prefix}${asset.path}`)!; assert.equal(file.length, asset.size_bytes); assert.equal(sha256(file), asset.sha256); }
    const allText = [...archive.values()].map((value) => value.toString('utf8')).join('\n');
    for (const canary of [privateComment, 'test-private-e2e-canary', 'test-input-e2e-canary', f.secretA, f.secretB]) assert.equal(allText.includes(canary), false);
    assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_evidence WHERE feedback_id=$1', [id])).rows[0].total, 1);
    t.diagnostic('실행한 명령 결과 수동 기록·전후 이미지·실제 ZIP 다운로드/표준 해제/전체 파일 해시 확인');

    stage = 'cross-project-object-isolation';
    for (const suffix of ['', '/comments', '/evidence', '/handoff.zip', `/assets/${image.id}`, `/snapshots/${original.snapshots[0].id}?format=dom`]) assert.equal(await probe(outsider, `/feedback/${id}${suffix}`), 404);
    assert.equal(await probe(outsider, `/notifications/${reNotice.id}/read`, 'PATCH'), 404);
    const stranger = { Authorization: `Bearer ${await f.bearer(f.b)}` };
    assert.equal((await f.request(`/feedback/${id}`, { headers: stranger })).response.status, 404);
    assert.equal((await fetch(`${f.apiOrigin}/api/v1/feedback/${id}/handoff.zip`, { headers: owner })).status, 403);
    assert.equal((await fetch(`${f.apiOrigin}/api/v1/feedback/${id}`)).status, 401);
    stage = 'logout-old-session';
    const cookies = await admin.context().cookies(`${publicApi}/api/v1/auth/me`), oldCookie = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
    assert.ok(oldCookie.length > 0); await admin.locator('[data-action=logout]').click(); await admin.locator('[name=login_name]').waitFor();
    assert.equal((await f.request('/auth/me', { headers: { Cookie: oldCookie } })).response.status, 401);
    await page.evaluate(() => (window as any).controller.destroy()); assert.equal(await page.locator('feedback-hub-root').count(), 0);
    t.diagnostic('두 프로젝트·세 Hub 계정·요청자 JWT·객체/알림 격리·로그아웃 세션 재사용 거부 확인');
  } catch (error) { throw new Error(`전체 E2E 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
  finally { for (const context of contexts) await context.close(); await browser.close(); }
});
