import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { chromium, expect, type Page } from '@playwright/test';
import { isolatedApi } from './helpers/isolated-api.js';
import { readAdminAssets } from './helpers/admin-assets.js';

test('Admin 직접 조작·즉시 반영·실패 복구·키보드', async (t) => {
  const assets = await readAdminAssets();
  const host = createServer((req, res) => {
    const asset = assets.get(new URL(req.url!, 'http://127.0.0.1').pathname);
    if (!asset) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', asset.type); res.end(asset.bytes);
  }).listen(0, '127.0.0.1');
  await once(host, 'listening');
  const origin = `http://127.0.0.1:${(host.address() as { port: number }).port}`, f = await isolatedApi(t, origin);
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  t.after(async () => { await browser.close(); host.close(); });
  const publicApi = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
  const bearer = await f.bearer(), titles = ['끌어 옮길 카드', '되돌아올 카드', '멘션 카드'];
  const ids: string[] = [];
  for (const title of titles) {
    const created = await f.request('/feedback', { method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title, content: '직접 조작 확인', context: { path: '/interaction' }, client_submission_id: randomUUID() }) });
    assert.equal(created.response.status, 201); ids.push(created.body.data.id);
  }
  const open = async (user = f.admin) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage(), problems: string[] = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.push(message.text()); });
    await page.route(`${publicApi}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(publicApi, f.apiOrigin) }));
    await page.goto(`${origin}/admin`);
    await page.locator('[name=login_name]').fill(user.loginName); await page.locator('[name=password]').fill(f.password); await page.locator('form').getByRole('button').click();
    await page.locator('.lanes .card').first().waitFor();
    return { page, problems, context };
  };
  const card = (page: Page, title: string) => page.locator('.feedback-list li').filter({ hasText: title });
  const drag = async (page: Page, title: string, lane: string, release = true) => {
    const from = (await card(page, title).boundingBox())!, to = (await page.locator(`[data-lane=${lane}]`).boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 30); await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 40, { steps: 3 }); await page.mouse.move(to.x + to.width / 2, to.y + 90, { steps: 8 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    if (release) await page.mouse.up();
  };
  const status = async (id: string) => (await f.client.query('SELECT status,version FROM feedback WHERE id=$1', [id])).rows[0];
  const { page, problems } = await open();

  await t.test('카드가 포인터를 따라오고 놓는 즉시 이동·저장', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/v1/feedback/*', async (route) => { if (route.request().method() === 'PATCH') await held; await route.fallback(); });
    await drag(page, titles[0], 'review', false);
    const ghost = (await page.locator('.card-ghost').boundingBox())!, lane = (await page.locator('[data-lane=review]').boundingBox())!;
    assert.ok(ghost.x + 60 > lane.x && ghost.x < lane.x + lane.width);
    assert.equal(await page.locator('[data-lane=done]').getAttribute('data-drop'), 'closed');
    assert.equal(await page.locator('[data-lane=review]').getAttribute('data-over'), '');
    await page.mouse.up();
    await expect(page.locator('[data-lane=review]')).toContainText(titles[0], { timeout: 500 });
    assert.equal((await status(ids[0])).status, 'received');
    release();
    await expect.poll(async () => (await status(ids[0])).status).toBe('review');
    await expect(page.locator('.card-ghost')).toHaveCount(0);
    assert.equal(await page.locator('.side-panel').isVisible(), false);
    await page.unroute('**/api/v1/feedback/*');
  });
  await t.test('저장 실패·허용되지 않은 단계·Esc에서는 원래 자리로 복귀', async () => {
    await page.route('**/api/v1/feedback/*', (route) => route.request().method() === 'PATCH' ? route.abort() : route.fallback());
    await drag(page, titles[1], 'review');
    await expect(page.getByRole('alert')).toContainText('서버에 연결하지 못했습니다');
    await expect(page.locator('[data-lane=received]')).toContainText(titles[1]);
    await page.unroute('**/api/v1/feedback/*');
    await drag(page, titles[1], 'progress');
    await drag(page, titles[1], 'review', false); await page.keyboard.press('Escape'); await page.mouse.up();
    await expect(page.locator('.card-ghost')).toHaveCount(0);
    assert.equal(await page.locator('[data-lifted],[data-drop]').count(), 0);
    assert.deepEqual(await status(ids[1]), { status: 'received', version: 1 });
  });
  await t.test('반영은 확인 후에만 저장', async () => {
    await drag(page, titles[0], 'progress');
    await expect.poll(async () => (await status(ids[0])).status).toBe('progress');
    await expect(page.locator('.filters')).toHaveAttribute('aria-busy', 'false');
    await drag(page, titles[0], 'done');
    const dialog = page.getByRole('dialog', { name: '반영됨으로 바꿀까요?' });
    await dialog.getByRole('button', { name: '취소' }).click(); await expect(dialog).toBeHidden();
    assert.equal((await status(ids[0])).status, 'progress');
    await drag(page, titles[0], 'done'); await dialog.getByRole('button', { name: '반영', exact: true }).click();
    await expect.poll(async () => (await status(ids[0])).status).toBe('done');
    await expect(dialog).toHaveCount(0);
  });
  await t.test('댓글 즉시 표시·전송 실패 시 본문 복원·키보드 멘션', async () => {
    await card(page, titles[2]).getByRole('button').press('Enter');
    const input = page.locator('.comment-form textarea');
    await page.route('**/comments', (route) => route.request().method() === 'POST' ? route.abort() : route.fallback());
    await input.fill('다시 보낼 댓글'); await input.press('Enter');
    await expect(page.locator('.comment-form [role=alert]')).toBeVisible();
    assert.equal(await input.inputValue(), '다시 보낼 댓글');
    await page.unroute('**/comments');
    await input.fill('첫 줄'); await input.press('Shift+Enter'); await input.pressSequentially('@mem'); await input.press('ArrowDown'); await input.press('Tab');
    await input.press('Enter');
    await expect(page.locator('.comment.member')).toContainText(`@${f.member.displayName}`);
    const { rows } = await f.client.query('SELECT c.content,m.mentioned_user_id AS user_id FROM feedback_comments c JOIN feedback_mentions m ON m.comment_id=c.id WHERE c.feedback_id=$1', [ids[2]]);
    assert.equal(rows.length, 1); assert.equal(rows[0].user_id, f.member.id); assert.ok(rows[0].content.startsWith('첫 줄\n'));
    await input.fill('공개 초안'); await page.locator('.discussion-tabs').getByRole('button', { name: '내부 메모' }).click();
    await expect(page.locator('.comment-form button:not([type])')).toHaveText('공개 댓글 등록');
    await input.fill(''); await expect(page.locator('.comment-form button:not([type])')).toHaveText('내부 메모 저장');
    await input.fill('비공개 내용'); await input.press('Enter'); await expect(page.locator('.comment')).toContainText('비공개 내용');
    assert.equal((await f.client.query('SELECT visibility FROM feedback_comments WHERE content=$1', ['비공개 내용'])).rows[0].visibility, 'internal');
    await page.keyboard.press('Escape');
    await expect(page.locator('.side-panel')).toBeHidden();
    assert.ok(await card(page, titles[2]).getByRole('button').evaluate((element) => element === document.activeElement));
  });
  await t.test('검색은 입력하는 동안 반영되고 초점과 이전 목록을 유지', async () => {
    const search = page.getByRole('searchbox', { name: '피드백 검색' });
    await search.pressSequentially('되돌아올', { delay: 90 });
    await expect(page.locator('.feedback-list li')).toHaveCount(1);
    assert.equal(await search.inputValue(), '되돌아올'); assert.ok(await search.evaluate((element) => element === document.activeElement));
    await search.fill('없는 피드백'); await page.getByRole('button', { name: '조건 초기화' }).click();
    await expect(page.locator('.feedback-list li')).toHaveCount(3); assert.equal(await search.inputValue(), '');
  });
  await t.test('작성 중인 입력은 확인 없이 닫히지 않음', async () => {
    await page.locator('.new-feedback').click();
    const dialog = page.getByRole('dialog', { name: '새 피드백' });
    await dialog.getByLabel('제목').fill('작성 중'); await page.mouse.click(5, 5); assert.equal(await dialog.isVisible(), true);
    for (let index = 0; index < 4; index++) await page.keyboard.press('Escape');
    const asking = page.getByRole('dialog', { name: '작성 중인 내용이 사라집니다.' });
    await expect(asking).toBeHidden(); assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press('Escape'); await asking.getByRole('button', { name: '취소' }).click(); assert.equal(await dialog.getByLabel('제목').inputValue(), '작성 중');
    await dialog.locator('header .icon-button').first().click(); await asking.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.locator('.new-feedback').click(); assert.equal(await dialog.getByLabel('제목').inputValue(), ''); await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
  await t.test('일반 구성원은 카드를 옮길 수 없고 좁은 화면에서도 넘치지 않음', async () => {
    const member = await open(f.member);
    await drag(member.page, titles[1], 'review');
    assert.equal(await member.page.locator('.card-ghost').count(), 0); assert.equal((await status(ids[1])).status, 'received');
    for (const width of [820, 320]) {
      await member.page.setViewportSize({ width, height: 740 });
      for (const step of [async () => {}, () => card(member.page, titles[1]).getByRole('button').click(), () => member.page.getByRole('tab', { name: '수정 기록' }).click(), () => member.page.getByRole('button', { name: '기록 추가' }).click()]) {
        await step();
        assert.ok(await member.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await member.page.keyboard.press('Escape'); await expect(member.page.locator('dialog')).toHaveCount(0);
      await member.page.getByRole('button', { name: '상세 닫기' }).click();
    }
    assert.deepEqual(member.problems, []); await member.context.close();
  });
  assert.deepEqual(problems, []);
});
