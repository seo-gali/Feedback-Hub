import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createZip } from '../apps/api/src/zip.js';
import { secretRedactor } from '../apps/api/src/redaction.js';
import { sanitizeSnapshot } from '@feedback-hub/contracts';
import { readArchive, sha256 } from './helpers/archive.js';

test('ZIP 표준 해제·한글 경로·CRC32·파일 해시', async () => {
  const entries = [{ path: 'feedback/검증.txt', bytes: Buffer.from('123456789') }, { path: 'feedback/empty.txt', bytes: Buffer.alloc(0) }, { path: 'feedback/binary.bin', bytes: Buffer.from([0, 255, 12, 87]) }];
  const zip = createZip(entries, new Date('2026-11-22T04:00:00Z'));
  assert.equal(zip.readUInt32LE(14), 0xcbf43926);
  const decoded = await readArchive(zip);
  assert.equal(decoded.size, entries.length);
  for (const entry of entries) assert.equal(sha256(decoded.get(entry.path)!), sha256(entry.bytes));
});
test('ZIP 경로 이탈·중복·파일명/크기/개수 제한', () => {
  for (const path of ['../x', '/absolute', 'C:/absolute', 'a\\b', 'a//b', 'a/./b', 'a/../b', 'a\u0000b', '']) assert.throws(() => createZip([{ path, bytes: Buffer.alloc(0) }]), { code: 'INVALID_ZIP_PATH' });
  const entry = { path: 'same', bytes: Buffer.alloc(0) };
  assert.throws(() => createZip([entry, entry]), { code: 'INVALID_ZIP_PATH' });
  assert.throws(() => createZip([{ path: 'a'.repeat(65536), bytes: Buffer.alloc(0) }]), { code: 'ZIP_TOO_LARGE' });
  assert.throws(() => createZip([{ path: 'large', bytes: Buffer.alloc(40 * 1024 * 1024) }]), { code: 'ZIP_TOO_LARGE' });
  assert.throws(() => createZip(Array(65536).fill(entry)), { code: 'ZIP_TOO_LARGE' });
});
test('인수인계 마스킹·알려진 비밀값 표현·사내 경로·URL 쿼리 제외', () => {
  const fake = 'test-only-key-abcd1234', redactor = secretRedactor({ FEEDBACK_INTEGRATION_SECRET_TEST: fake });
  for (const form of [fake, encodeURIComponent(fake), Buffer.from(fake).toString('base64')]) {
    assert.equal(redactor.contains(Buffer.from(form)), true);
    assert.equal(redactor.contains(Buffer.from(redactor.text(form))), false);
  }
  const masked = redactor.text('C:\\private\\test /home/test/secrets https://example.test/path?private=ignored#fragment someone@example.test');
  assert.ok(!masked.includes('private') && !masked.includes('/home/') && !masked.includes('?') && !masked.includes('someone@'));
  const snapshot = redactor.snapshot(sanitizeSnapshot({ type: 0, childNodes: [{ type: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, textContent: fake }] }] }));
  assert.equal(redactor.contains(Buffer.from(JSON.stringify(snapshot))), false);
  assert.equal(secretRedactor({ ADMIN_PW: 'short' }).weak, true);
});
