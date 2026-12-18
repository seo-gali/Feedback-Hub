import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitizeSnapshot, snapshotHtml } from '../packages/contracts/src/snapshot.js';

test('DOM 사본의 민감 영역·입력·코드·외부 자원 제거와 이스케이프', () => {
  const element = (tagName: string, text: string, attributes = {}) => ({ type: 2, tagName, attributes, childNodes: [{ type: 3, textContent: text }] });
  const sanitized = sanitizeSnapshot({ type: 0, childNodes: [element('div', 'private-canary', { 'data-feedback-private': '' }),
    element('input', 'input-canary', { value: 'input-canary' }), element('script', 'script-canary'),
    element('style', 'css-canary'), element('iframe', 'frame-canary', { src: 'https://external.invalid' }),
    element('div', 'public <img src=x> a@example.test', { onclick: 'handler-canary', 'data-token': 'attr-canary', style: 'color:#123456;background-image:url(https://external.invalid);width:200px' })] });
  const json = JSON.stringify(sanitized), html = snapshotHtml(sanitized);
  for (const marker of ['private-canary', 'input-canary', 'script-canary', 'css-canary', 'frame-canary', 'handler-canary', 'attr-canary', 'external.invalid', 'a@example.test']) assert.ok(!json.includes(marker) && !html.includes(marker));
  assert.ok(html.includes('&lt;img src=x&gt;'));
  assert.ok(html.includes('default-src'));
  assert.ok(json.includes('color:#123456') && json.includes('width:200px'));
  assert.ok(!html.includes('<script') && !html.includes('<iframe'));
  assert.deepEqual(sanitizeSnapshot(sanitized), sanitized);
});

test('잘못된 DOM·과도한 깊이·과도한 텍스트 거부', () => {
  for (const input of [null, [], {}, { type: 2, tagName: 'div', childNodes: [] }, { type: 0, childNodes: [{ type: 3, textContent: 'x'.repeat(20001) }] }]) assert.throws(() => sanitizeSnapshot(input));
  let tree: unknown = { type: 3, textContent: 'text' };
  for (let depth = 0; depth < 65; depth++) tree = { type: 2, tagName: 'div', childNodes: [tree] };
  assert.throws(() => sanitizeSnapshot({ type: 0, childNodes: [tree] }));
});
