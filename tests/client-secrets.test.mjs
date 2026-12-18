import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchedSecretNames } from '../scripts/check-client-secrets.mjs';

test('실제 값 검사기가 원문·JSON 이스케이프·URL 인코딩·base64를 감지', () => {
  const value = 'test-only-"password\\with spaces';
  const secrets = { TEST_ONLY_PASSWORD: value };
  for (const form of [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), Buffer.from(value).toString('base64')]) {
    const result = matchedSecretNames(Buffer.from(`prefix ${form} suffix`), secrets);
    assert.deepEqual(result, ['TEST_ONLY_PASSWORD']);
    assert.ok(!JSON.stringify(result).includes(value));
  }
});

test('공개 주소만 있는 출력은 통과하고 누락·짧은 검사값은 거부', () => {
  assert.deepEqual(matchedSecretNames(Buffer.from('https://public.example/api'), { TEST_ONLY_SECRET: 'test-only-secret-value' }), []);
  assert.throws(() => matchedSecretNames(Buffer.from('output'), { TEST_ONLY_SECRET: '' }));
  assert.throws(() => matchedSecretNames(Buffer.from('output'), { TEST_ONLY_SECRET: 'short' }));
});
