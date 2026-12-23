import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { chromium, type Browser, type BrowserContext, type Page, type Response } from '@playwright/test';
import { isolatedApi } from './helpers/isolated-api.js';

test('작업 3 피드백 API·Admin 검증', async (t) => {
  const f = await isolatedApi(t);
  const admin = await f.login();
  const member = await f.login(f.member);
  const outsider = await f.login(f.outsider);
  const token = await f.bearer();
  const otherToken = await f.bearer(f.a, { sub: 'other-requester' });
  const auth = { Authorization: `Bearer ${token}` };
  const adminHeaders = { Cookie: admin.cookie, Origin: f.origin, 'X-CSRF-Token': admin.csrf };
  const memberHeaders = { Cookie: member.cookie, Origin: f.origin, 'X-CSRF-Token': member.csrf };
  const payload = (overrides = {}) => ({ project_key: f.a.key, kind: 'bug', title: `test-${randomUUID()}`,
    content: '  first line\nsecond line  ', context: { path: '/screen?private=value#fragment', viewport: { width: 1280, height: 720 }, scroll: { x: 0, y: 10 } },
    client_submission_id: randomUUID(), ...overrides });
  const send = (path: string, method: string, body: unknown, headers: Record<string, string> = auth) => f.request(path, {
    method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  let record: any;

  await t.test('서버 소유 필드·컨텍스트 정제·동일 제출 중복 방지', async () => {
    const canary = randomUUID();
    const data = payload({ requester_id: f.outsider.id, status: 'done', assignee_id: f.admin.id, version: 99,
      context: { path: '/screen?private=value#fragment', environment: { password: canary }, unknown: canary } });
    const result = await send('/feedback', 'POST', data);
    assert.equal(result.response.status, 201);
    record = result.body.data;
    assert.equal(record.status, 'received'); assert.equal(record.assignee_id, null); assert.equal(record.version, 1);
    assert.notEqual(record.requester_id, f.outsider.id);
    assert.equal(record.content, data.content); assert.equal(record.context.path, '/screen');
    assert.ok(!JSON.stringify(record).includes('private=value'));
    assert.ok(!JSON.stringify(record).includes(canary));
    const again = await send('/feedback', 'POST', data);
    assert.equal(again.response.status, 200); assert.equal(again.body.data.id, record.id);
    for (const change of [{ title: 'different' }, { content: 'changed' }, { kind: 'other' }, { context: { path: '/new' } }]) {
      const conflict = await send('/feedback', 'POST', { ...data, ...change });
      assert.equal(conflict.response.status, 409);
      assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
    }
    const events = await f.client.query("SELECT count(*)::int AS total FROM feedback_events WHERE feedback_id=$1 AND event_type='created'", [record.id]);
    assert.equal(events.rows[0].total, 1);
  });

  await t.test('비인증·요청자 소유권·프로젝트 데이터 격리', async () => {
    for (const path of ['/feedback', `/feedback/${record.id}`]) assert.equal((await f.request(path)).response.status, 401);
    assert.equal((await send('/feedback', 'POST', payload(), {})).response.status, 401);
    const second = await send('/feedback', 'POST', payload(), { Authorization: `Bearer ${otherToken}` });
    assert.equal(second.response.status, 201);
    const own = await f.request(`/feedback?requester_id=${second.body.data.requester_id}`, { headers: auth });
    assert.deepEqual(own.body.data.items.map((item: any) => item.id), [record.id]);
    assert.equal((await f.request(`/feedback/${second.body.data.id}`, { headers: auth })).response.status, 404);
    assert.equal((await f.request(`/feedback?project_key=${f.b.key}`, { headers: auth })).response.status, 403);
    assert.equal((await send('/feedback', 'POST', payload({ project_key: f.b.key }))).response.status, 403);
    assert.equal((await f.request(`/feedback/${record.id}`, { headers: { Cookie: outsider.cookie } })).response.status, 404);
    const memberList = await f.request(`/feedback?project_key=${f.a.key}`, { headers: memberHeaders });
    assert.equal(memberList.body.data.total, 2);
  });

  await t.test('관리자만 단일 담당자·상태 변경, 버전 충돌 및 이벤트 원자성', async () => {
    const patch = { expected_version: 1, status: 'review', assignee_id: f.member.id };
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', patch, memberHeaders)).response.status, 403);
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', patch)).response.status, 403);
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', { ...patch, assignee_id: f.outsider.id }, adminHeaders)).response.status, 400);
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', { ...patch, assignee_id: [f.member.id] }, adminHeaders)).response.status, 400);
    const updated = await send(`/feedback/${record.id}`, 'PATCH', patch, adminHeaders);
    assert.equal(updated.response.status, 200); assert.equal(updated.body.data.version, 2);
    assert.equal(updated.body.data.assignee_id, f.member.id); assert.equal(updated.body.data.status, 'review');
    const eventCount = async () => (await f.client.query('SELECT count(*)::int AS total FROM feedback_events WHERE feedback_id=$1', [record.id])).rows[0].total;
    const before = await eventCount();
    assert.equal(before, 3);
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', patch, adminHeaders)).response.status, 409);
    assert.equal(await eventCount(), before);
    const noop = await send(`/feedback/${record.id}`, 'PATCH', { ...patch, expected_version: 2 }, adminHeaders);
    assert.equal(noop.body.data.version, 2); assert.equal(await eventCount(), before);
    const unassigned = await send(`/feedback/${record.id}`, 'PATCH', { expected_version: 2, assignee_id: null }, adminHeaders);
    assert.equal(unassigned.body.data.version, 3); assert.equal(unassigned.body.data.assignee_id, null);
    assert.equal((await send(`/feedback/${record.id}`, 'PATCH', { expected_version: 3, status: 're_requested' }, adminHeaders)).response.status, 400);
  });

  await t.test('필터·리터럴 검색·안정적 페이징·입력 검증', async () => {
    const prefix = `paging-${randomUUID()}`;
    for (const title of [`${prefix} one %_`, `${prefix} two`]) assert.equal((await send('/feedback', 'POST', payload({ title, kind: 'improvement' }))).response.status, 201);
    const list = async (query: string) => f.request(`/feedback?project_key=${f.a.key}&${query}`, { headers: adminHeaders });
    const q = encodeURIComponent(prefix);
    const first = (await list(`q=${q}&kind=improvement&status=received&assignee_id=unassigned&limit=1&page=1`)).body.data;
    const second = (await list(`q=${q}&limit=1&page=2`)).body.data;
    assert.equal(first.total, 2); assert.equal(first.items.length, 1); assert.equal(second.items.length, 1);
    assert.notEqual(first.items[0].id, second.items[0].id);
    assert.equal((await list(`q=${q}&limit=1&page=1`)).body.data.items[0].id, first.items[0].id);
    assert.equal((await list('q=%25_')).body.data.total, 1);
    for (const query of ['limit=101', 'limit=0', 'page=-1', 'page=1.5', 'assignee_id=invalid', 'status=unknown']) assert.equal((await list(query)).response.status, 400);
    for (const body of [payload({ title: '\u0000' }), payload({ kind: 'unknown' }), payload({ client_submission_id: 'invalid' }), payload({ context: { path: '//external.example' } }), []]) {
      assert.equal((await send('/feedback', 'POST', body)).response.status, 400);
    }
  });

  await t.test('실제 브라우저 등록·상세·관리자 변경·일반 구성원 권한·모바일 화면', async () => {
    let stage = 'launch';
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
      const publicOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(publicOrigin).hostname));
      const title = `browser-${randomUUID()}`;
      let browserRecordId = '';
      for (const user of [f.admin, f.member]) {
        const context: BrowserContext = await browser.newContext();
        const page: Page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.route(`${publicOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(publicOrigin, f.apiOrigin) }));
        stage = 'login';
        await page.goto(f.origin);
        await page.locator('input[name=login_name]').fill(user.loginName);
        await page.locator('input[name=password]').fill(f.password);
        await page.locator('form').getByRole('button').click();
        await page.locator('header button[data-action=logout]').waitFor();
        if (user === f.admin) {
          stage = 'create';
          await page.locator('.new-feedback summary').click();
          await page.locator('input[name=title]').fill(title);
          await page.locator('textarea[name=content]').fill('browser test content');
          const created: Promise<Response> = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/feedback'));
          await page.locator('.new-feedback form button').click();
          const response: Response = await created; assert.equal(response.status(), 201);
          browserRecordId = (await response.json()).data.id;
          stage = 'edit';
          await page.locator('.assignment-form select').nth(0).selectOption('review');
          await page.locator('.assignment-form select').nth(1).selectOption(f.member.id);
          const changed: Promise<Response> = page.waitForResponse((response) => response.request().method() === 'PATCH');
          await page.locator('.assignment-form button').click();
          const patched: Response = await changed; assert.equal(patched.status(), 200); assert.equal((await patched.json()).data.version, 2);
          await page.waitForFunction(() => document.querySelector('.feedback-status')?.textContent?.includes('검토 중'));
          await page.locator('.assignment-form select').nth(0).selectOption('progress');
          const progressed = page.waitForResponse((response) => response.request().method() === 'PATCH');
          await page.locator('.assignment-form button').click();
          const progressResponse = await progressed; assert.equal(progressResponse.status(), 200); assert.equal((await progressResponse.json()).data.version, 3);
        } else {
          stage = 'member';
          await page.locator('.feedback-list button').filter({ hasText: title }).click();
          await page.locator('.feedback-detail h2').waitFor();
          assert.equal(await page.locator('.assignment-form').count(), 0);
          const me = (await (await context.request.get(`${f.apiOrigin}/api/v1/auth/me`)).json()).data;
          const denied = await context.request.patch(`${f.apiOrigin}/api/v1/feedback/${browserRecordId}`, {
            headers: { Origin: f.origin, 'X-CSRF-Token': me.csrf_token }, data: { expected_version: 3, status: 'done' }
          });
          assert.equal(denied.status(), 403);
        }
        stage = 'mobile';
        await page.setViewportSize({ width: 320, height: 740 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await context.close();
      }
    } catch (error) {
      throw new Error(`피드백 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}`);
    } finally { await browser?.close(); }
  });
});
