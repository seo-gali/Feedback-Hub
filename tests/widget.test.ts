import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { build } from 'vite';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { isolatedApi } from './helpers/isolated-api.js';
import { readArchive } from './helpers/archive.js';

test('공통 Widget·화면 자료 실제 브라우저 검증', async (t) => {
  const widgetIife = await readFile('packages/widget/dist/widget.iife.js', 'utf8');
  const widgetEsm = await readFile('packages/widget/dist/widget.es.js', 'utf8');
  const browserSetup = await readFile('tests/fixtures/widget-browser-setup.js', 'utf8');
  const react = await build({ configFile: false, envDir: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: { write: false, minify: false, lib: { entry: fileURLToPath(new URL('./fixtures/widget-react-host.ts', import.meta.url)), formats: ['es'], fileName: 'react-host' } }
  });
  const outputs = Array.isArray(react) ? react : [react];
  const reactCode = outputs.flatMap((output) => 'output' in output ? output.output : []).find((output) => output.type === 'chunk');
  assert.ok(reactCode?.type === 'chunk');
  const hostServer = createServer((req, res) => {
    const path = new URL(req.url!, 'http://127.0.0.1').pathname;
    res.setHeader('Cache-Control', 'no-store');
    if (path.endsWith('/sdk.iife.js') || path.endsWith('/sdk.es.js') || path.endsWith('/react.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.end(path.endsWith('/react.js') ? reactCode!.code : path.endsWith('/sdk.es.js') ? widgetEsm : widgetIife);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>button{font-size:80px!important;background:red!important}</style><div id="host">HTML host</div><span style="position:fixed;left:120px;top:60px;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;color:#f0f">hidden-text</span><div data-feedback-private style="position:fixed;left:8px;top:8px;width:80px;height:20px">test-private-canary</div><input type="password" value="test-input-canary"><div contenteditable="true">editor-canary</div><button type="button" style="font-size:14px!important">snapshot-button</button><a href="/link-canary">snapshot-link</a><p id="capture-target">Target public text someone@example.test</p>');
  });
  hostServer.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => hostServer.close((error) => error ? reject(error) : resolve())));
  await once(hostServer, 'listening');
  const f = await isolatedApi(t, `http://127.0.0.1:${(hostServer.address() as { port: number }).port}`);
  const token = await f.bearer();
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    for (const [host, format] of [['html', 'iife'], ['react', 'iife'], ['html', 'es']] as const) {
      await t.test(`${host} 호스트 / ${format} 동일 SDK 등록·재시도·정리`, async () => {
        let stage = 'setup';
        const postStatuses: number[] = [];
        const networkReasons: string[] = [];
        const context: BrowserContext = await browser!.newContext();
        try {
          const page: Page = await context.newPage();
          page.setDefaultTimeout(10_000);
          page.on('response', (response) => { if (response.request().method() === 'POST') postStatuses.push(response.status()); });
          page.on('requestfailed', (request) => { networkReasons.push(/^net::ERR_[A-Z_]+$/.test(request.failure()?.errorText ?? '') ? request.failure()!.errorText : 'RequestFailed'); });
          const publicOrigin = f.apiOrigin;
          assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(publicOrigin).hostname));
          await context.addCookies([{ url: publicOrigin, name: 'test_only_host_session', value: randomUUID() }]);
          const submissions: string[] = [];
          let failNext = true;
          let cookieSent = false;
          let postedContext: any;
          await page.route(`${publicOrigin}/api/v1/**`, async (route) => {
            const request = route.request();
            cookieSent ||= Boolean((await request.allHeaders()).cookie);
            if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/feedback')) {
              const body = request.postDataJSON();
              submissions.push(body.client_submission_id); postedContext = body.context;
              if (failNext) { failNext = false; return route.fulfill({ status: 502, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': f.origin }, body: '{}' }); }
            }
            await route.continue();
          });
          await page.goto(`${f.origin}/__widget-test/${host}?ignored=test#fragment`);
          assert.equal(await page.locator('feedback-hub-root').count(), 0);
          stage = 'load-sdk';
          if (format === 'iife') await page.addScriptTag({ url: `${f.origin}/__widget-test/sdk.iife.js` });
          stage = 'configure-sdk';
          await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format, apiBaseUrl: `${publicOrigin}/api/v1`, projectKey: f.a.key, token });
          await page.addScriptTag({ type: 'module', content: browserSetup });
          await page.waitForFunction(() => typeof (window as any).mountWidget === 'function');
          stage = `mount-${host}`;
          if (host === 'react') await page.addScriptTag({ type: 'module', url: `${f.origin}/__widget-test/react.js` });
          else await page.evaluate(() => (window as any).mountWidget());
          const root = page.locator('feedback-hub-root');
          stage = 'wait-launcher';
          await root.locator('.launcher').waitFor();
          assert.equal(await page.evaluate(() => (window as any).tokenCalls), 0);
          stage = 'duplicate-mount';
          await page.evaluate(() => { (window as any).mountWidget(); (window as any).mountWidget(); });
          assert.equal(await root.count(), 1);
          stage = 'draft-and-context';
          const title = `widget-${randomUUID()} <img src=x onerror=alert(1)>`;
          await root.locator('.launcher').press('Enter');
          assert.equal(await root.locator('input[name=title]').evaluate((element) => element === (element.getRootNode() as ShadowRoot).activeElement), true);
          await root.locator('input[name=title]').fill(title);
          await root.locator('textarea[name=content]').fill('test-only widget content');
          await root.locator('input[name=kind][value=improvement]').check();
          await root.locator('textarea[name=content]').press('Escape');
          await root.locator('.launcher').press('Enter');
          assert.equal(await root.locator('input[name=title]').inputValue(), title);
          await page.evaluate(() => (window as any).controller.updateContext({ screenId: 'updated-screen', appVersion: 'test-2' }));
          await root.locator('form button[type=submit]').click();
          assert.equal(await root.locator('.preview h3').innerText(), title);
          assert.equal(await root.locator('.preview img').count(), 0);
          assert.ok((await root.locator('[data-context]').innerText()).includes('updated-screen'));
          stage = 'token-error';
          await page.evaluate(() => { (window as any).tokenMode = 'failed'; });
          await root.locator('[data-action=send]').click();
          await root.locator('[role=alert]').waitFor();
          assert.equal(submissions.length, 0);
          assert.ok(!(await root.locator('[role=alert]').innerText()).includes('test-only-error-detail'));
          await page.evaluate(() => { (window as any).tokenMode = 'ok'; });
          stage = 'http-error';
          await root.locator('[data-action=send]').click();
          await root.locator('[role=alert]').waitFor();
          assert.equal(submissions.length, 1);
          stage = 'retry-success';
          await root.locator('[data-action=send]').click();
          await page.waitForFunction(() => (document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('form') as HTMLFormElement).hidden === false);
          assert.equal(submissions.length, 2); assert.equal(submissions[0], submissions[1]);
          assert.equal(postedContext.screen_id, 'updated-screen'); assert.equal(postedContext.app_version, 'test-2');
          assert.equal(postedContext.path, `/__widget-test/${host}`); assert.equal(cookieSent, false);
          assert.equal(await root.locator('input[name=title]').inputValue(), '');
          stage = 'mine-and-mobile';
          await root.locator('[data-action=mine]').click();
          await root.locator('.mine > .records button').filter({ hasText: title }).click();
          await root.locator('article').waitFor();
          assert.equal(await root.locator('article h3').innerText(), title);
          assert.equal(await root.locator('.launcher').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(0, 102, 204)');
          await page.setViewportSize({ width: 320, height: 740 });
          const bounds = await root.locator('.panel').boundingBox();
          assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          stage = 'destroy-pending-token';
          await root.locator('[data-action=write]').click();
          await root.locator('input[name=title]').fill('destroy-test');
          await root.locator('textarea[name=content]').fill('test-only');
          await root.locator('form button[type=submit]').click();
          await page.evaluate(() => { (window as any).tokenMode = 'pending'; });
          await root.locator('[data-action=send]').click();
          await page.waitForFunction(() => typeof (window as any).releaseToken === 'function');
          const bodyClickAllowed = await page.evaluate(async () => {
            const win = window as any, picker = document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('[data-action=pick]') as HTMLButtonElement;
            win.controller.destroy(); win.controller.destroy(); picker.disabled = false; picker.click(); win.releaseToken();
            await new Promise((resolve) => setTimeout(resolve, 100));
            return document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          });
          assert.equal(bodyClickAllowed, true);
          assert.equal(await root.count(), 0); assert.equal(submissions.length, 2);
        } catch (error) {
          const helperError = error instanceof Error && error.message.includes('__name is not defined');
          const state = await context.pages()[0]?.evaluate(() => ({ calls: (window as any).tokenCalls,
            alert: document.querySelector('feedback-hub-root')?.shadowRoot?.querySelector('[role=alert]')?.textContent,
            formHidden: (document.querySelector('feedback-hub-root')?.shadowRoot?.querySelector('form') as HTMLFormElement | null)?.hidden })).catch(() => null);
          throw new Error(`Widget 브라우저 검사 실패: host=${host}, format=${format}, stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}, transpilerHelper=${helperError}, postStatuses=${JSON.stringify(postStatuses)}, networkReasons=${JSON.stringify(networkReasons)}, state=${JSON.stringify(state)}`);
        } finally { await context.close(); }
      });
    }
    await t.test('화면 마스킹·부분 업로드 재시도·직접 이미지·Admin 격리 열람', async () => {
      let stage = 'capture-setup';
      const context = await browser!.newContext();
      let adminContext: BrowserContext | undefined;
      try {
        const page = await context.newPage(); page.setDefaultTimeout(10_000);
        let failAsset = true, createdFeedback = 0;
        await page.route(`${f.apiOrigin}/api/v1/**`, (route) => {
          const request = route.request(), path = new URL(request.url()).pathname;
          if (request.method() === 'POST' && path.endsWith('/feedback')) createdFeedback++;
          if (request.method() === 'POST' && path.endsWith('/assets') && failAsset) { failAsset = false; return route.fulfill({ status: 503, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': f.origin }, body: '{}' }); }
          return route.continue();
        });
        await page.goto(`${f.origin}/__widget-test/capture`);
        await page.addScriptTag({ url: `${f.origin}/__widget-test/sdk.iife.js` });
        await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format: 'iife', apiBaseUrl: `${f.apiOrigin}/api/v1`, projectKey: f.a.key, token });
        await page.addScriptTag({ type: 'module', content: browserSetup });
        await page.waitForFunction(() => typeof (window as any).mountWidget === 'function');
        await page.evaluate(() => (window as any).mountWidget());
        const root = page.locator('feedback-hub-root');
        await root.locator('.launcher').click();
        const title = `capture-${randomUUID()}`;
        await root.locator('input[name=title]').fill(title);
        await root.locator('textarea[name=content]').fill('test-only captured screen');
        stage = 'capture-and-mask';
        await root.locator('[data-action=capture]').click();
        await root.locator('[data-canvas] canvas').waitFor();
        const dom = await root.locator('[data-dom]').textContent();
        assert.ok(dom?.includes('snapshot-button') && dom.includes('snapshot-link'));
        assert.ok(!dom?.includes('editor-canary') && !dom?.includes('link-canary'));
        assert.ok(dom && !dom.includes('test-private-canary') && !dom.includes('test-input-canary') && !dom.includes('someone@example.test'));
        const masked = await root.locator('[data-canvas] canvas').evaluate((canvas) => [...(canvas as HTMLCanvasElement).getContext('2d')!.getImageData(10, 10, 1, 1).data]);
        assert.deepEqual(masked, [0, 0, 0, 255]);
        const hidden = await root.locator('[data-canvas] canvas').evaluate((canvas) => {
          const { data } = (canvas as HTMLCanvasElement).getContext('2d')!.getImageData(110, 40, 200, 60);
          return data.filter((value, index) => index % 4 === 0 && value > 180 && data[index + 1] < 120 && data[index + 2] > 180).length;
        });
        assert.equal(hidden, 0);
        const numeric = root.locator('[data-canvas] details');
        await numeric.locator('summary').press('Enter');
        await numeric.getByRole('spinbutton').nth(0).fill('20');
        await numeric.getByRole('spinbutton').nth(1).fill('20');
        await numeric.getByRole('button').press('Enter');
        assert.match(await numeric.getByRole('status').innerText(), /가렸습니다/);
        const canvas = root.locator('[data-canvas] canvas');
        const covered = await canvas.evaluate(element => {
          const c = element as HTMLCanvasElement;
          return [...c.getContext('2d')!.getImageData(Math.floor(c.width / 4), Math.floor(c.height / 4), 1, 1).data];
        });
        assert.deepEqual(covered, [0, 0, 0, 255]);
        await numeric.locator('summary').press('Enter');
        await canvas.scrollIntoViewIfNeeded();
        const box = await canvas.boundingBox(); assert.ok(box);
        await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
        await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.65); await page.mouse.up();
        const manualMask = await canvas.evaluate((element) => [...(element as HTMLCanvasElement).getContext('2d')!.getImageData(Math.floor((element as HTMLCanvasElement).width * 0.55), Math.floor((element as HTMLCanvasElement).height * 0.55), 1, 1).data]);
        assert.deepEqual(manualMask, [0, 0, 0, 255]);
        await root.locator('[data-action=clear-capture]').click();
        await root.locator('[data-action=pick]').click();
        await page.locator('#capture-target').hover();
        assert.equal(await root.locator('.pick-outline').isVisible(), true);
        await page.locator('#capture-target').click();
        await root.locator('[data-canvas] canvas').waitFor();
        await root.locator('form button[type=submit]').click();
        await root.locator('[role=alert]').waitFor();
        assert.equal(createdFeedback, 0);
        const imageBytes = await root.locator('[data-canvas] canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
        await root.locator('input[name=reviewed]').check();
        await root.locator('form button[type=submit]').click();
        await root.locator('.preview canvas').waitFor();
        stage = 'partial-upload';
        await root.locator('[data-action=send]').click();
        await root.locator('[role=alert]').waitFor();
        assert.equal(createdFeedback, 1);
        assert.ok((await root.locator('.body > p[role=status]').innerText()).includes('미완료'));
        assert.equal(await root.locator('[data-action=back]').isDisabled(), true);
        const stored = await f.client.query('SELECT id FROM feedback WHERE title=$1', [title]);
        assert.equal(stored.rowCount, 1); const feedbackId = stored.rows[0].id;
        await root.locator('[data-action=send]').click();
        await page.waitForFunction(() => !(document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('form') as HTMLFormElement).hidden);
        assert.equal(createdFeedback, 1);
        const detail = await f.request(`/feedback/${feedbackId}`, { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(detail.body.data.assets.length, 3); assert.equal(detail.body.data.snapshots.length, 1);
        assert.equal(detail.body.data.snapshots[0].capture_status, 'partial');
        assert.ok(detail.body.data.snapshots[0].target_selector.startsWith('p:nth-of-type('));
        stage = 'direct-image';
        await root.locator('input[name=title]').fill(`direct-${randomUUID()}`);
        await root.locator('textarea[name=content]').fill('test-only direct image');
        await root.locator('input[name=image]').setInputFiles({ name: 'direct.png', mimeType: 'image/png', buffer: Buffer.from(imageBytes, 'base64') });
        await root.locator('[data-canvas] canvas').waitFor();
        await root.locator('input[name=reviewed]').check();
        await root.locator('form button[type=submit]').click();
        await root.locator('[data-action=send]').click();
        await page.waitForFunction(() => !(document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('form') as HTMLFormElement).hidden);
        assert.equal(createdFeedback, 2);
        stage = 'admin-login';
        adminContext = await browser!.newContext();
        const adminPage = await adminContext.newPage(); adminPage.setDefaultTimeout(10_000);
        const apiOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
        assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(apiOrigin).hostname));
        await adminPage.route(`${apiOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(apiOrigin, f.apiOrigin) }));
        await adminPage.goto('http://127.0.0.1:5174');
        await adminPage.locator('input[name=login_name]').fill(f.admin.loginName);
        await adminPage.locator('input[name=password]').fill(f.password);
        await adminPage.locator('form').getByRole('button').click();
        await adminPage.locator('.feedback-list button').filter({ hasText: title }).click();
        stage = 'admin-image';
        await adminPage.getByRole('tab', { name: /^자료/ }).click();
        await adminPage.locator('.evidence-actions button').nth(0).click();
        await adminPage.locator('.evidence-image').waitFor();
        assert.ok(await adminPage.locator('.evidence-image').evaluate((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
        stage = 'admin-html';
        await adminPage.locator('.evidence-actions button').nth(1).click();
        const iframe = adminPage.locator('.evidence-viewer iframe'); await iframe.waitFor();
        assert.equal(await iframe.getAttribute('sandbox'), '');
        assert.equal(await iframe.getAttribute('referrerpolicy'), 'no-referrer');
        const htmlText = await adminPage.frameLocator('.evidence-viewer iframe').locator('body').innerText();
        assert.ok(!htmlText.includes('test-private-canary') && !htmlText.includes('test-input-canary'));
        const canReadFrame = await adminPage.evaluate(() => { try { return Boolean(document.querySelector('iframe')!.contentWindow!.document.body); } catch { return false; } });
        assert.equal(canReadFrame, false);
        stage = 'admin-dom-and-download';
        await adminPage.locator('.evidence-actions button').nth(2).click();
        await adminPage.locator('.dom-preview').waitFor();
        assert.ok(!(await adminPage.locator('.dom-preview').innerText()).includes('test-private-canary'));
        const download = adminPage.waitForEvent('download');
        await adminPage.locator('.evidence-viewer li button').first().click();
        assert.equal(await (await download).failure(), null);
      } catch (error) { throw new Error(`화면 자료 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
      finally { await adminContext?.close(); await context.close(); }
    });
    await t.test('Admin 공개/내부 대화·실명 멘션 선택·Widget 공개 답변·수동 갱신', async () => {
      let stage = 'create';
      const widgetContext: BrowserContext = await browser!.newContext();
      const adminContext: BrowserContext = await browser!.newContext();
      try {
        const title = `discussion-${randomUUID()}`;
        const created = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title, content: 'test-only discussion', context: { path: '/discussion' }, client_submission_id: randomUUID() }) });
        assert.equal(created.response.status, 201);
        const apiOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
        assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(apiOrigin).hostname));
        const adminPage: Page = await adminContext.newPage(); adminPage.setDefaultTimeout(10_000);
        await adminPage.route(`${apiOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(apiOrigin, f.apiOrigin) }));
        await adminPage.goto('http://127.0.0.1:5174');
        await adminPage.locator('input[name=login_name]').fill(f.admin.loginName);
        await adminPage.locator('input[name=password]').fill(f.password);
        await adminPage.locator('form').getByRole('button').click();
        await adminPage.locator('.feedback-list button').filter({ hasText: title }).click();
        const publicText = `public-${randomUUID()} <img src=x onerror=alert(1)>`;
        const internalText = `internal-${randomUUID()}`;
        stage = 'admin-public-mention';
        await adminPage.locator('.comment-form textarea').fill(`${publicText} @${f.member.displayName.slice(0, 3)}`);
        await adminPage.locator('.mention-options').getByRole('option', { name: f.member.displayName }).waitFor();
        await adminPage.locator('.comment-form textarea').press('Enter');
        assert.ok((await adminPage.locator('.comment-form textarea').inputValue()).endsWith(`@${f.member.displayName} `));
        const publicResponse = adminPage.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/comments'));
        await adminPage.locator('.comment-form button[type=submit],.comment-form button:not([type])').click();
        const saved = await publicResponse; assert.equal(saved.status(), 201);
        assert.equal((await saved.json()).data.mentions[0].user_id, f.member.id);
        await adminPage.locator('.discussion .comment.member').filter({ hasText: publicText }).waitFor();
        assert.equal(await adminPage.locator('.discussion .comment img').count(), 0);
        stage = 'admin-internal';
        await adminPage.locator('.discussion').getByRole('button', { name: '내부 메모', exact: true }).click();
        await adminPage.locator('.comment-form textarea').fill(internalText);
        await adminPage.locator('.discussion').getByRole('button', { name: '공개 대화', exact: true }).click();
        assert.equal(await adminPage.locator('.comment-form button:not([type])').innerText(), '내부 메모 저장');
        const internalResponse = adminPage.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/comments'));
        await adminPage.locator('.comment-form button:not([type])').click();
        const savedInternal = await internalResponse; assert.equal(savedInternal.status(), 201); assert.equal((await savedInternal.json()).data.visibility, 'internal');
        await adminPage.locator('.discussion .comment').filter({ hasText: internalText }).waitFor();
        await adminPage.locator('.discussion').getByRole('button', { name: '공개 대화', exact: true }).click();
        assert.ok(!(await adminPage.locator('.discussion .conversation').innerText()).includes(internalText));
        stage = 'widget-public';
        const page: Page = await widgetContext.newPage(); page.setDefaultTimeout(10_000);
        await page.goto(`${f.origin}/__widget-test/discussion`);
        await page.addScriptTag({ url: `${f.origin}/__widget-test/sdk.iife.js` });
        await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format: 'iife', apiBaseUrl: `${f.apiOrigin}/api/v1`, projectKey: f.a.key, token });
        await page.addScriptTag({ type: 'module', content: browserSetup });
        await page.waitForFunction(() => typeof (window as any).mountWidget === 'function');
        await page.evaluate(() => (window as any).mountWidget());
        const root = page.locator('feedback-hub-root'); await root.locator('.launcher').click();
        await root.locator('[data-action=mine]').click();
        await root.locator('.mine > .records button').filter({ hasText: title }).click();
        await root.locator('.widget-conversation .comment.member').filter({ hasText: publicText }).waitFor();
        assert.ok(!(await root.locator('.widget-conversation').innerText()).includes(internalText));
        assert.equal(await root.locator('.widget-conversation img').count(), 0);
        assert.equal(await root.getByRole('button', { name: '내부 메모', exact: true }).count(), 0);
        stage = 'widget-reply';
        const requesterText = `requester-${randomUUID()}`;
        await root.locator('textarea[name=comment-content]').fill(`${requesterText} @${f.admin.displayName.slice(0, 3)}`);
        await root.getByRole('option', { name: f.admin.displayName }).click();
        const replyResponse = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/comments'));
        await root.locator('[data-action=comment]').click();
        const reply = await replyResponse; assert.equal(reply.status(), 201);
        const replyData = (await reply.json()).data; assert.equal(replyData.author_kind, 'requester'); assert.equal(replyData.mentions[0].user_id, f.admin.id); assert.equal(replyData.author_id, created.body.data.requester_id);
        await root.locator('.widget-conversation .comment.requester').filter({ hasText: requesterText }).waitFor();
        assert.ok(await root.locator('.widget-conversation .system-event').count() > 0);
        stage = 'manual-refresh-and-mobile';
        await adminPage.locator('.comment-form textarea').fill('unsaved-test-draft');
        await adminPage.locator('.discussion').getByRole('button', { name: '대화 새로고침', exact: true }).click();
        await adminPage.locator('.discussion .comment.requester').filter({ hasText: requesterText }).waitFor();
        assert.equal(await adminPage.locator('.comment-form textarea').inputValue(), 'unsaved-test-draft');
        await adminPage.setViewportSize({ width: 320, height: 740 });
        assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.setViewportSize({ width: 320, height: 740 });
        const box = await root.locator('.panel').boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= 320);
      } catch (error) { throw new Error(`댓글 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
      finally { await widgetContext.close(); await adminContext.close(); }
    });
    await t.test('Admin·Widget 알림 필터·읽음·오래된 댓글로 이동·수신자 격리', async () => {
      let stage = 'setup';
      const adminContext: BrowserContext = await browser!.newContext(), widgetContext: BrowserContext = await browser!.newContext();
      try {
        const title = `notification-${randomUUID()}`, text = `notification-reply-${randomUUID()}`;
        const created = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title, content: 'test-only notification', context: { path: '/notifications' }, client_submission_id: randomUUID() }) });
        assert.equal(created.response.status, 201); const id = created.body.data.id;
        const owner = await f.login(), member = await f.login(f.member);
        const adminHeaders = { Cookie: owner.cookie, Origin: f.origin, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' };
        assert.equal((await f.request(`/feedback/${id}`, { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ expected_version: 1, assignee_id: f.member.id }) })).response.status, 200);
        const comment = await f.request(`/feedback/${id}/comments`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ content: text, mentioned_user_ids: [f.member.id] }) });
        assert.equal(comment.response.status, 201); const commentId = comment.body.data.id;
        await f.client.query("UPDATE feedback_comments SET created_at=now()-interval '2 minutes' WHERE id=$1", [commentId]);
        await f.client.query("INSERT INTO feedback_comments(feedback_id,author_id,content) SELECT $1,$2,'later-test-comment-'||i FROM generate_series(1,51) i", [id, f.admin.id]);
        const memberList = await f.request('/notifications', { headers: { Cookie: member.cookie } });
        const notification = memberList.body.data.items.find((item: any) => item.comment_id === commentId); assert.ok(notification);
        const focus = await f.request(`/feedback/${id}/comments?focus_comment_id=${commentId}`, { headers: { Cookie: member.cookie } });
        assert.equal(focus.body.data.page, 1); assert.ok(focus.body.data.items.some((item: any) => item.id === commentId));
        const apiOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
        assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(apiOrigin).hostname));
        const adminPage: Page = await adminContext.newPage(); adminPage.setDefaultTimeout(10_000);
        await adminPage.route(`${apiOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(apiOrigin, f.apiOrigin) }));
        await adminPage.goto('http://127.0.0.1:5174');
        await adminPage.locator('input[name=login_name]').fill(f.member.loginName);
        await adminPage.locator('input[name=password]').fill(f.password);
        await adminPage.locator('form').getByRole('button').click();
        stage = 'member-bell';
        await adminPage.locator('header [data-action=notifications]').click();
        await adminPage.locator('.notification-panel li button').filter({ hasText: text }).waitFor();
        await adminPage.locator('.notification-panel').getByRole('button', { name: '멘션', exact: true }).click();
        await adminPage.locator('.notification-panel li button').filter({ hasText: text }).click();
        stage = 'member-focus';
        await adminPage.locator(`#comment-${commentId}`).waitFor();
        assert.ok((await adminPage.locator(`#comment-${commentId}`).getAttribute('class'))?.includes('focused'));
        const read = await f.client.query('SELECT read_at FROM notifications WHERE id=$1', [notification.id]); assert.ok(read.rows[0].read_at);
        stage = 'widget-notification';
        const page: Page = await widgetContext.newPage(); page.setDefaultTimeout(10_000);
        await page.goto(`${f.origin}/__widget-test/notifications`);
        await page.addScriptTag({ url: `${f.origin}/__widget-test/sdk.iife.js` });
        await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format: 'iife', apiBaseUrl: `${f.apiOrigin}/api/v1`, projectKey: f.a.key, token });
        await page.addScriptTag({ type: 'module', content: browserSetup }); await page.waitForFunction(() => typeof (window as any).mountWidget === 'function');
        await page.evaluate(() => (window as any).mountWidget());
        const root = page.locator('feedback-hub-root'); await root.locator('.launcher').click();
        await root.locator('[data-action=notifications]').click();
        await root.locator('.notification-records button').filter({ hasText: text }).click();
        await root.locator(`[data-comment-id="${commentId}"]`).waitFor();
        assert.ok((await root.locator(`[data-comment-id="${commentId}"]`).innerText()).includes(text));
        await root.locator('[data-action=notifications]').click();
        await root.locator('[data-action=notification-read-all]').click();
        await page.waitForFunction(() => document.querySelector('feedback-hub-root')!.shadowRoot!.querySelector('[data-action=notifications]')!.getAttribute('aria-label') === '알림 0개');
        const unread = await f.request('/notifications/unread-count', { headers: { Authorization: `Bearer ${token}` } }); assert.equal(unread.body.data.count, 0);
        assert.ok((await f.request('/notifications/unread-count', { headers: { Cookie: member.cookie } })).body.data.count > 0);
        stage = 'member-read-all-mobile';
        await adminPage.locator('header [data-action=notifications]').click();
        await adminPage.locator('.notification-panel').getByRole('button', { name: '모두 읽음', exact: true }).click();
        await adminPage.waitForFunction(() => document.querySelector('header [data-action=notifications]')!.getAttribute('aria-label') === '알림 0개');
        await adminPage.setViewportSize({ width: 320, height: 740 });
        const box = await adminPage.locator('.notification-panel').boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= 320);
      } catch (error) { throw new Error(`알림 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
      finally { await adminContext.close(); await widgetContext.close(); }
    });
    await t.test('상태 순서·의뢰자 재요청·이전 대화 유지·담당 알림 브라우저 흐름', async () => {
      let stage = 'setup';
      const adminContext: BrowserContext = await browser!.newContext(), widgetContext: BrowserContext = await browser!.newContext();
      try {
        const title = `workflow-${randomUUID()}`, previousText = `previous-${randomUUID()}`, reason = `re-request-${randomUUID()}`;
        const result = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title, content: 'original workflow content', context: { path: '/workflow' }, client_submission_id: randomUUID() }) });
        assert.equal(result.response.status, 201); const id = result.body.data.id;
        assert.equal((await f.request(`/feedback/${id}/comments`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: previousText }) })).response.status, 201);
        const apiOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
        assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(apiOrigin).hostname));
        const adminPage: Page = await adminContext.newPage(); adminPage.setDefaultTimeout(10_000);
        await adminPage.route(`${apiOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(apiOrigin, f.apiOrigin) }));
        await adminPage.goto('http://127.0.0.1:5174');
        await adminPage.locator('input[name=login_name]').fill(f.admin.loginName);
        await adminPage.locator('input[name=password]').fill(f.password);
        await adminPage.locator('form').getByRole('button').click();
        await adminPage.locator('.feedback-list button').filter({ hasText: title }).click();
        stage = 'status-sequence';
        assert.equal(await adminPage.locator('.assignment-form option[value=progress]').isDisabled(), true);
        await adminPage.locator('.comment-form textarea').fill('draft-retained-through-status');
        for (const [status, label] of [['review', '검토 중'], ['progress', '진행 중'], ['done', '반영됨']] as const) {
          stage = `status-${status}`;
          await adminPage.locator('.assignment-form select').nth(0).selectOption(status);
          if (status === 'review') await adminPage.locator('.assignment-form select').nth(1).selectOption(f.member.id);
          const [changed] = await Promise.all([
            adminPage.waitForResponse((response) => response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith(`/feedback/${id}`)),
            adminPage.locator('.assignment-form button').click()
          ]);
          assert.equal(changed.status(), 200);
          await adminPage.waitForFunction((value) => document.querySelector('.feedback-status')?.textContent?.includes(value), label);
        }
        assert.equal(await adminPage.locator('.comment-form textarea').inputValue(), 'draft-retained-through-status');
        stage = 'requester-reopen';
        const page: Page = await widgetContext.newPage(); page.setDefaultTimeout(10_000);
        await page.goto(`${f.origin}/__widget-test/workflow`); await page.addScriptTag({ url: `${f.origin}/__widget-test/sdk.iife.js` });
        await page.evaluate((config) => { (window as any).widgetConfig = config; }, { format: 'iife', apiBaseUrl: `${f.apiOrigin}/api/v1`, projectKey: f.a.key, token });
        await page.addScriptTag({ type: 'module', content: browserSetup }); await page.waitForFunction(() => typeof (window as any).mountWidget === 'function');
        await page.evaluate(() => (window as any).mountWidget());
        const root = page.locator('feedback-hub-root'); await root.locator('.launcher').click(); await root.locator('[data-action=mine]').click();
        await root.locator('.mine > .records button').filter({ hasText: title }).click();
        await root.locator('.re-request-box').waitFor(); await root.locator('textarea[name=re-request-content]').fill(reason);
        const reopened = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/re-request'));
        await root.locator('[data-action=re-request]').click();
        const response = await reopened; assert.equal(response.status(), 200); assert.equal((await response.json()).data.version, 5);
        await root.locator('.widget-conversation .comment').filter({ hasText: reason }).waitFor();
        assert.ok((await root.locator('.widget-conversation').innerText()).includes(previousText));
        assert.equal(await root.locator('.re-request-box').isHidden(), true);
        stage = 'admin-review-again';
        await adminPage.getByRole('button', { name: '새로고침', exact: true }).click();
        await adminPage.waitForFunction(() => document.querySelector('.feedback-status')?.textContent?.includes('재요청'));
        assert.equal(await adminPage.locator('.assignment-form option[value=progress]').isDisabled(), true);
        await adminPage.locator('.assignment-form select').nth(0).selectOption('review');
        const reviewed = adminPage.waitForResponse((result) => result.request().method() === 'PATCH' && new URL(result.url()).pathname.endsWith(`/feedback/${id}`));
        await adminPage.locator('.assignment-form button').click(); assert.equal((await reviewed).status(), 200);
        const notice = await f.client.query("SELECT recipient_id,comment_id FROM notifications WHERE feedback_id=$1 AND type='re_requested'", [id]);
        assert.equal(notice.rowCount, 1); assert.equal(notice.rows[0].recipient_id, f.member.id); assert.ok(notice.rows[0].comment_id);
      } catch (error) { throw new Error(`재요청 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
      finally { await adminContext.close(); await widgetContext.close(); }
    });
    await t.test('Admin 전후 이미지 마스킹·수동 증빙·ZIP 다운로드 해시 검증', async () => {
      let stage = 'setup';
      const context = await browser!.newContext();
      try {
        const title = `evidence-${randomUUID()}`;
        const result = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title, content: 'manual evidence browser test', context: { path: '/evidence' }, client_submission_id: randomUUID() }) });
        assert.equal(result.response.status, 201); const id = result.body.data.id;
        const apiOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
        const page = await context.newPage(); page.setDefaultTimeout(10_000);
        await page.route(`${apiOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(apiOrigin, f.apiOrigin) }));
        await page.goto('http://127.0.0.1:5174');
        await page.locator('input[name=login_name]').fill(f.admin.loginName); await page.locator('input[name=password]').fill(f.password); await page.locator('form').getByRole('button').click();
        await page.locator('.feedback-list button').filter({ hasText: title }).click();
        await page.getByRole('tab', { name: '수정 기록' }).click(); await page.getByRole('button', { name: '기록 추가' }).click();
        const form = page.locator('.evidence-form'); await form.waitFor();
        await form.locator('[name=root_cause]').fill('test-only root cause'); await form.locator('[name=change_summary]').fill('manual test record'); await form.locator('[name=verification]').fill('test-only command; exit=0; observed test result');
        await form.locator('[name=commit_hash]').fill('abcdef0123456789'); await form.locator('[name=requester_reply_draft]').fill('not sent, test-only reply draft');
        stage = 'image-review';
        for (const [name, color] of [['before', 'red'], ['after', 'blue']]) {
          const png = Buffer.from(await page.evaluate((fill) => { const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32; const drawing = canvas.getContext('2d')!; drawing.fillStyle = fill; drawing.fillRect(0, 0, 32, 32); return canvas.toDataURL().split(',')[1]; }, color), 'base64');
          await form.locator(`[name=${name}-image]`).setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: png });
          await form.locator(`[name=${name}-image-reviewed]`).waitFor();
        }
        await form.locator('button[type=submit]').click();
        await page.locator('.evidence-editor [role=alert]').waitFor();
        assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_evidence WHERE feedback_id=$1', [id])).rows[0].total, 0);
        const canvas = form.locator('canvas').first(), bounds = await canvas.boundingBox(); assert.ok(bounds);
        await page.mouse.move(bounds.x + 2, bounds.y + 2); await page.mouse.down(); await page.mouse.move(bounds.x + 16, bounds.y + 16); await page.mouse.up();
        assert.equal(await canvas.evaluate((node) => { const pixel = (node as HTMLCanvasElement).getContext('2d')!.getImageData(8, 8, 1, 1).data; return pixel[0] + pixel[1] + pixel[2]; }), 0);
        await form.locator('[name=before-image-reviewed]').check(); await form.locator('[name=after-image-reviewed]').check();
        stage = 'save-record';
        const saved = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/evidence'));
        await form.locator('button[type=submit]').click(); assert.equal((await saved).status(), 201);
        await page.locator('.evidence-records article').waitFor();
        assert.ok((await page.locator('.evidence-records').innerText()).includes('test-only root cause'));
        const assets = (await f.client.query('SELECT visibility,kind FROM feedback_assets WHERE feedback_id=$1 ORDER BY kind', [id])).rows;
        assert.equal(assets.length, 2); assert.ok(assets.every((asset) => asset.visibility === 'internal'));
        assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_comments WHERE feedback_id=$1', [id])).rows[0].total, 0);
        stage = 'zip-download';
        const download = page.waitForEvent('download'); await page.locator('.handoff-download').click();
        const file = await download; assert.equal(await file.failure(), null);
        const entries = await readArchive(await readFile((await file.path())!));
        const json = JSON.parse(entries.get(`feedback-${id}/feedback.json`)!.toString()); assert.equal(json.assets.length, 0); assert.equal(entries.size, 2);
        stage = 'zip-hash-refusal';
        await page.route(`${apiOrigin}/api/v1/feedback/${id}/handoff.zip`, async (route) => {
          const response = await route.fetch({ url: `${f.apiOrigin}/api/v1/feedback/${id}/handoff.zip` });
          await route.fulfill({ response, headers: { ...response.headers(), 'x-content-sha256': '0'.repeat(64) } });
        });
        let unexpectedDownloads = 0; page.on('download', () => { unexpectedDownloads++; });
        await page.locator('.handoff-download').click(); await page.locator('.evidence-editor [role=alert]').waitFor();
        assert.ok((await page.locator('.evidence-editor [role=alert]').innerText()).includes('해시 검증에 실패'));
        assert.equal(unexpectedDownloads, 0);
      } catch (error) { throw new Error(`수정 증빙 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`); }
      finally { await context.close(); }
    });
  } finally { await browser?.close(); }
});
