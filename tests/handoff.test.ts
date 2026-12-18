import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';
import { SNAPSHOT_CSP } from '@feedback-hub/contracts';
import { isolatedApi } from './helpers/isolated-api.js';
import { readArchive, sha256 } from './helpers/archive.js';

test('작업 9 실제 ZIP·수동 증빙·권한·변조 차단', async (t) => {
  const f = await isolatedApi(t), owner = { Authorization: `Bearer ${await f.bearer()}` };
  const session = await f.login(), colleague = await f.login(f.member), outside = await f.login(f.outsider);
  const admin = { Cookie: session.cookie, Origin: f.origin, 'X-CSRF-Token': session.csrf }, member = { Cookie: colleague.cookie, Origin: f.origin, 'X-CSRF-Token': colleague.csrf };
  const send = (path: string, body: unknown, headers: Record<string, string> = admin) => f.request(path, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const fetchApi = (path: string, headers: Record<string, string> = admin) => fetch(`${f.apiOrigin}/api/v1${path}`, { headers });
  const created = await send('/feedback', { project_key: f.a.key, kind: 'bug', title: 'handoff test', content: `public request ${f.secretA} C:\\private\\settings https://example.test/path?private=canary`, context: { path: '/board?ignored=canary#fragment', screen_id: 'board' }, client_submission_id: randomUUID() }, owner);
  assert.equal(created.response.status, 201); const id = created.body.data.id;
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  let png: Buffer;
  try {
    const page = await browser.newPage();
    png = Buffer.from(await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; canvas.getContext('2d')!.fillRect(0, 0, 16, 16); return canvas.toDataURL().split(',')[1]; }), 'base64');
  } finally { await browser.close(); }
  const upload = async (kind: string, visibility: string, feedbackId = id) => {
    const response = await fetch(`${f.apiOrigin}/api/v1/feedback/${feedbackId}/assets?filename=${encodeURIComponent('검증.png')}&kind=${kind}&visibility=${visibility}`, { method: 'POST', headers: { ...admin, 'Content-Type': 'image/png', 'X-Feedback-Reviewed': 'true' }, body: new Uint8Array(png) });
    assert.equal(response.status, 201); return (await response.json()).data;
  };
  const before = await upload('before', 'public'), attachment = await upload('attachment', 'public'), after = await upload('after', 'internal');
  await send(`/feedback/${id}/comments`, { content: 'public thread', visibility: 'public' });
  await send(`/feedback/${id}/comments`, { content: 'test-internal-comment-canary', visibility: 'internal' });
  const snapshot = await send(`/feedback/${id}/snapshots`, { reviewed: true, image_asset_id: before.id, dom: { type: 0, childNodes: [
    { type: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, textContent: `visible ${f.secretB}` }] },
    { type: 2, tagName: 'div', attributes: { 'data-feedback-private': '' }, childNodes: [{ type: 3, textContent: 'test-private-dom-canary' }] },
    { type: 2, tagName: 'script', attributes: {}, childNodes: [{ type: 3, textContent: 'script-canary' }] }
  ] } }, owner);
  assert.equal(snapshot.response.status, 201);
  const originalAssets = (await f.client.query('SELECT * FROM feedback_assets WHERE feedback_id=$1 ORDER BY id', [id])).rows;
  const originalHashes = new Map<string, string>();
  for (const asset of originalAssets) originalHashes.set(asset.id, sha256(await readFile(resolve(f.storageDirectory, asset.object_key))));
  await t.test('요청자·비인증·다른 프로젝트의 ZIP/증빙 차단', async () => {
    for (const suffix of ['handoff.zip', 'evidence']) {
      assert.equal((await fetchApi(`/feedback/${id}/${suffix}`, {})).status, 401);
      assert.equal((await fetchApi(`/feedback/${id}/${suffix}`, owner)).status, 403);
      assert.equal((await fetchApi(`/feedback/${id}/${suffix}`, { Cookie: outside.cookie })).status, 404);
    }
  });
  await t.test('ZIP 실제 해제·JSON 버전/공개 파일·해시·민감정보 제외·원본 보존', async () => {
    const response = await fetchApi(`/feedback/${id}/handoff.zip`, member); assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(sha256(bytes), response.headers.get('x-content-sha256'));
    const entries = await readArchive(bytes), prefix = `feedback-${id}/`;
    const data = JSON.parse(entries.get(`${prefix}feedback.json`)!.toString('utf8'));
    assert.deepEqual(Object.keys(data).sort(), ['assets', 'comments', 'context', 'exported_at', 'feedback', 'schema_version', 'status_history', 'target'].sort());
    assert.equal(data.schema_version, 1); assert.equal(data.comments.length, 1); assert.equal(data.assets.length, 4);
    assert.equal(data.context.path, '/board'); assert.ok(data.assets.some((asset: any) => asset.id === attachment.id && asset.path.startsWith('files/')));
    assert.ok(!data.assets.some((asset: any) => asset.id === after.id));
    for (const asset of data.assets) { const saved = entries.get(`${prefix}${asset.path}`)!; assert.equal(saved.length, asset.size_bytes); assert.equal(sha256(saved), asset.sha256); }
    assert.equal(entries.size, data.assets.length + 2);
    const text = [...entries.values()].map((entry) => entry.toString('utf8')).join('\n');
    for (const canary of [f.secretA, f.secretB, 'test-internal-comment-canary', 'test-private-dom-canary', 'script-canary', 'C:\\private', '?private=']) assert.equal(text.includes(canary), false);
    assert.ok(text.includes('default-src &#39;none&#39;') && !text.includes('<script'));
    const offline = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    try {
      const page = await offline.newPage(); let requests = 0; page.on('request', () => { requests++; });
      const html = [...entries].find(([path]) => path.endsWith('.html'))![1].toString('utf8');
      await page.setContent(html);
      assert.equal(await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content'), SNAPSHOT_CSP);
      assert.equal(await page.locator('script,iframe,form,input').count(), 0); assert.equal(requests, 0);
    } finally { await offline.close(); }
    for (const asset of originalAssets) assert.equal(sha256(await readFile(resolve(f.storageDirectory, asset.object_key))), originalHashes.get(asset.id));
    assert.equal((await f.client.query("SELECT count(*)::int AS total FROM feedback_events WHERE feedback_id=$1 AND event_type='exported'", [id])).rows[0].total, 1);
  });
  await t.test('전후 이미지·수동 명령/커밋 기록과 원문·댓글 보존', async () => {
    const body = { root_cause: 'test-only cause', change_summary: 'manual test record, no external code changed', verification: 'test command; exit=0; test-only result', commit_hash: 'abcdef0123456789', commit_message: 'test-only commit reference', requester_reply_draft: 'draft, not sent', before_asset_id: before.id, after_asset_id: after.id };
    assert.equal((await send(`/feedback/${id}/evidence`, body, owner)).response.status, 403);
    assert.equal((await send(`/feedback/${id}/evidence`, body, { Cookie: outside.cookie, Origin: f.origin, 'X-CSRF-Token': outside.csrf })).response.status, 404);
    for (const invalid of [{ ...body, before_asset_id: randomUUID() }, { ...body, commit_hash: '../invalid' }, { ...body, verification: '' }]) assert.equal((await send(`/feedback/${id}/evidence`, invalid)).response.status, 400);
    const result = await send(`/feedback/${id}/evidence`, body, member); assert.equal(result.response.status, 201);
    assert.equal(result.body.data.after_asset_id, after.id); assert.equal(result.body.data.verification, body.verification);
    const saved = await f.request(`/feedback/${id}/evidence`, { headers: admin }); assert.equal(saved.body.data.length, 1);
    const record = (await f.request(`/feedback/${id}`, { headers: owner })).body.data;
    assert.equal(record.version, 1); assert.ok(record.content === created.body.data.content);
    assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_comments WHERE feedback_id=$1', [id])).rows[0].total, 2);
  });
  await t.test('공개 자산 변조 시 ZIP/증빙 거부·기대 해시 유지', async () => {
    const asset = originalAssets.find((asset) => asset.id === before.id)!;
    const root = resolve(f.storageDirectory), path = resolve(root, asset.object_key); assert.ok(path.startsWith(`${root}${sep}`));
    await appendFile(path, 'test-only-tamper');
    assert.equal((await fetchApi(`/feedback/${id}/handoff.zip`)).status, 409);
    assert.equal((await send(`/feedback/${id}/evidence`, { root_cause: 'cause', change_summary: 'change', verification: 'test', before_asset_id: before.id })).response.status, 409);
    assert.equal((await f.client.query('SELECT sha256 FROM feedback_assets WHERE id=$1', [before.id])).rows[0].sha256, asset.sha256);
    assert.equal((await f.client.query("SELECT count(*)::int AS total FROM feedback_events WHERE feedback_id=$1 AND event_type='exported'", [id])).rows[0].total, 1);
  });
});
