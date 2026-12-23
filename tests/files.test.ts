import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { isolatedApi } from './helpers/isolated-api.js';

test('작업 5 실제 이미지·DOM·비공개 저장 API', async (t) => {
  const f = await isolatedApi(t);
  const auth = { Authorization: `Bearer ${await f.bearer()}` };
  const otherAuth = { Authorization: `Bearer ${await f.bearer(f.a, { sub: 'other-requester' })}` };
  const session = await f.login();
  const admin = { Cookie: session.cookie, Origin: f.origin, 'X-CSRF-Token': session.csrf };
  const fetchApi = (path: string, init: RequestInit = {}) => fetch(`${f.apiOrigin}/api/v1${path}`, init);
  const create = async () => {
    const result = await f.request('/feedback', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title: 'files test', content: 'test-only', context: { path: '/files-test' }, client_submission_id: randomUUID() }) });
    assert.equal(result.response.status, 201); return result.body.data.id as string;
  };
  const upload = (id: string, bytes: Buffer, mime = 'image/png', headers: Record<string, string> = auth, query = '') => fetchApi(`/feedback/${id}/assets?filename=test-image&${query}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': mime, 'X-Feedback-Reviewed': 'true' }, body: new Uint8Array(bytes)
  });
  let browser: Browser | undefined;
  const images: Record<string, Buffer> = {};
  const variants: Buffer[] = [];
  try {
    browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    const page = await browser.newPage();
    for (const mime of ['image/png', 'image/jpeg', 'image/webp']) {
      const encoded = await page.evaluate((type) => { const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16;
        const context = canvas.getContext('2d')!; context.fillStyle = '#285a9c'; context.fillRect(0, 0, 16, 16); return canvas.toDataURL(type).split(',')[1]; }, mime);
      images[mime] = Buffer.from(encoded, 'base64');
    }
    for (let index = 0; index < 11; index++) {
      const encoded = await page.evaluate((color) => { const canvas = document.createElement('canvas'); canvas.width = 8; canvas.height = 8;
        const context = canvas.getContext('2d')!; context.fillStyle = color; context.fillRect(0, 0, 8, 8); return canvas.toDataURL('image/png').split(',')[1]; }, `rgb(${index * 20},60,80)`);
      variants.push(Buffer.from(encoded, 'base64'));
    }
    await page.close();
  } finally { await browser?.close(); }

  const id = await create();
  let imageId = '';
  await t.test('실제 PNG·JPEG·WebP 업로드·SHA-256 다운로드·중복 재전송', async () => {
    for (const [mime, bytes] of Object.entries(images)) {
      const response = await upload(id, bytes, mime);
      assert.equal(response.status, 201);
      const asset = (await response.json()).data;
      assert.equal(asset.content_type, mime); assert.ok(!Object.hasOwn(asset, 'object_key'));
      const download = await fetchApi(`/feedback/${id}/assets/${asset.id}`, { headers: auth });
      assert.equal(download.status, 200); assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
      const saved = Buffer.from(await download.arrayBuffer());
      assert.equal(saved.length, asset.size_bytes); assert.equal(createHash('sha256').update(saved).digest('hex'), asset.sha256);
      const duplicate = await upload(id, bytes, mime);
      assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).data.id, asset.id);
      if (mime === 'image/png') imageId = asset.id;
    }
  });

  await t.test('마스킹 검토·형식/시그니처·크기·파일 수 제한과 타 요청자 차단', async () => {
    assert.equal((await fetchApi(`/feedback/${id}/assets?filename=x`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/png' }, body: new Uint8Array(images['image/png']) })).status, 400);
    assert.equal((await upload(id, Buffer.from('<svg><script>test</script></svg>'))).status, 415);
    assert.equal((await upload(id, images['image/jpeg'], 'image/png')).status, 415);
    assert.equal((await upload(id, images['image/png'].subarray(0, 20))).status, 415);
    assert.equal((await upload(id, Buffer.alloc(10 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await upload(id, images['image/png'], 'image/png', otherAuth)).status, 404);
    assert.equal((await fetchApi(`/feedback/${id}/assets/${imageId}`, { headers: otherAuth })).status, 404);
    assert.equal((await upload(id, images['image/png'], 'image/png', auth, 'visibility=internal')).status, 403);
    const quotaId = await create();
    for (const bytes of variants.slice(0, 10)) assert.equal((await upload(quotaId, bytes)).status, 201);
    assert.equal((await upload(quotaId, variants[10])).status, 413);
    const totalQuotaId = await create();
    for (let index = 0; index < 3; index++) await f.client.query(`INSERT INTO feedback_assets(feedback_id,uploaded_by,object_key,original_filename,content_type,size_bytes,sha256,kind)
      VALUES($1,$2,$3,'quota-fixture','application/octet-stream',10485760,$4,'attachment')`,
    [totalQuotaId, f.admin.id, `${totalQuotaId}/${randomUUID()}`, createHash('sha256').update(`quota-${index}`).digest('hex')]);
    assert.equal((await upload(totalQuotaId, images['image/png'])).status, 413);
  });

  await t.test('내부 첨부 비노출·다른 프로젝트 거부·DOM/HTML 안전 사본과 재시도', async () => {
    const internal = await upload(id, images['image/png'], 'image/png', admin, 'visibility=internal');
    assert.equal(internal.status, 201); const internalId = (await internal.json()).data.id;
    assert.equal((await fetchApi(`/feedback/${id}/assets/${internalId}`, { headers: auth })).status, 404);
    const outsider = await f.login(f.outsider);
    assert.equal((await fetchApi(`/feedback/${id}/assets/${imageId}`, { headers: { Cookie: outsider.cookie } })).status, 404);
    const dom = { type: 0, childNodes: [{ type: 2, tagName: 'div', attributes: { 'data-feedback-private': '' }, childNodes: [{ type: 3, textContent: 'private-canary' }] },
      { type: 2, tagName: 'div', attributes: { contenteditable: 'true' }, childNodes: [{ type: 3, textContent: 'editor-canary' }] },
      { type: 2, tagName: 'a', attributes: { href: 'link-canary' }, childNodes: [{ type: 3, textContent: 'safe-link' }] },
      { type: 2, tagName: 'button', attributes: { formaction: 'handler-canary' }, childNodes: [{ type: 3, textContent: 'safe-button 010.1234.5678 / +82 10-1234-5678 / 900101-5678901 / 4111 1111 1111 1111' }] },
      { type: 2, tagName: 'p', attributes: { onclick: 'handler-canary' }, childNodes: [{ type: 3, textContent: 'safe text <script>literal</script>' }] }] };
    const body = { dom, image_asset_id: imageId, reviewed: true, target: { selector_hint: 'p:nth-of-type(1)', rect: { x: 0, y: 0, width: 16, height: 16 } } };
    const send = () => f.request(`/feedback/${id}/snapshots`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await send(); assert.equal(result.response.status, 201);
    const snapshotId = result.body.data.id;
    const again = await send(); assert.equal(again.response.status, 200); assert.equal(again.body.data.id, snapshotId);
    for (const format of ['dom', 'html', 'image']) {
      const download = await fetchApi(`/feedback/${id}/snapshots/${snapshotId}?format=${format}`, { headers: auth });
      assert.equal(download.status, 200);
      if (format !== 'image') {
        const contents = await download.text();
        assert.ok(contents.includes('safe-button') && contents.includes('safe-link'));
        assert.doesNotMatch(contents, /canary|1234|5678|900101|4111/);
      }
    }
    const detail = await f.request(`/feedback/${id}`, { headers: auth });
    assert.ok(detail.body.data.assets.every((asset: any) => asset.visibility === 'public' && !Object.hasOwn(asset, 'object_key')));
    assert.equal(detail.body.data.snapshots.length, 1); assert.equal(detail.body.data.snapshots[0].capture_status, 'partial');
    assert.equal((await fetchApi(`/feedback/${id}/snapshots/${snapshotId}`, { headers: otherAuth })).status, 404);
    const invalid = await f.request(`/feedback/${id}/snapshots`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ reviewed: true, dom: {} }) });
    assert.equal(invalid.response.status, 400);
  });

  await t.test('저장 파일 변조 후 다운로드·동일 업로드의 해시 검증 실패', async () => {
    const { rows } = await f.client.query('SELECT object_key FROM feedback_assets WHERE id=$1', [imageId]);
    const root = resolve(f.storageDirectory), path = resolve(root, rows[0].object_key);
    assert.ok(path.startsWith(`${root}${sep}`));
    await appendFile(path, 'test-only-tamper');
    assert.equal((await fetchApi(`/feedback/${id}/assets/${imageId}`, { headers: auth })).status, 409);
    assert.equal((await upload(id, images['image/png'])).status, 409);
  });
});
