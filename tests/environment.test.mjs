import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readApiConfig, readDatabaseUrl, readMaintenanceDatabaseUrl } from '../apps/api/src/config.ts';

const databaseUrl = 'postgresql://local:example@127.0.0.1:55432/feedback_test';

test('관리 명령은 API 접속 설정으로 대체하지 않음', () => {
  assert.throws(() => readMaintenanceDatabaseUrl({ DATABASE_URL: databaseUrl }), /MAINTENANCE_DATABASE_URL/);
  const owner = databaseUrl.replace('local:', 'maintenance:');
  assert.equal(readMaintenanceDatabaseUrl({ DATABASE_URL: databaseUrl, MAINTENANCE_DATABASE_URL: owner }), owner);
  assert.equal(readApiConfig({ DATABASE_URL: databaseUrl, MAINTENANCE_DATABASE_URL: owner }).databaseUrl, databaseUrl);
});

test('DB 설정 누락 시 pg의 기본 데이터베이스로 연결하지 않음', () => {
  for (const DATABASE_URL of [undefined, '', '  ', 'http://127.0.0.1/test', 'postgresql://127.0.0.1']) {
    assert.throws(() => readDatabaseUrl({ DATABASE_URL }), /DATABASE_URL/);
  }
  assert.equal(readDatabaseUrl({ DATABASE_URL: databaseUrl }), databaseUrl);
  assert.equal(readDatabaseUrl({ DATABASE_URL: 'postgres://127.0.0.1/test' }), 'postgres://127.0.0.1/test');
});

test('설정 오류 메시지에 접속 비밀값을 포함하지 않음', () => {
  const secret = 'do-not-print-this';
  assert.throws(() => readDatabaseUrl({ DATABASE_URL: `https://user:${secret}@example.com/test` }), (error) => {
    assert.ok(!error.message.includes(secret));
    return true;
  });
});

test('API 기본 주소와 허용 출처 설정', () => {
  const config = readApiConfig({
    DATABASE_URL: databaseUrl,
    API_ALLOWED_ORIGINS: ' http://127.0.0.1:5174, https://example.com, '
  });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 4000);
  assert.deepEqual(config.allowedOrigins, ['http://127.0.0.1:5174', 'https://example.com']);
});

test('외부 바인딩 및 잘못된 포트 거부', () => {
  for (const API_HOST of ['0.0.0.0', '192.168.1.2', 'example.com', '']) {
    assert.throws(() => readApiConfig({ DATABASE_URL: databaseUrl, API_HOST }), /API_HOST/);
  }
  for (const API_PORT of ['0', '65536', '4000.5', '1e3', '0xFA0', '', ' ', 'NaN']) {
    assert.throws(() => readApiConfig({ DATABASE_URL: databaseUrl, API_PORT }), /API_PORT/);
  }
  assert.equal(readApiConfig({ DATABASE_URL: databaseUrl, API_HOST: '::1', API_PORT: '65535' }).port, 65535);
});

test('출처에 경로·자격 증명·쿼리·해시 및 비 HTTP 스킴 거부', () => {
  for (const API_ALLOWED_ORIGINS of [
    'https://example.com/path', 'https://user:password@example.com',
    'https://example.com?token=example', 'https://example.com#fragment',
    'file:///tmp/test', '*', 'invalid'
  ]) {
    assert.throws(() => readApiConfig({ DATABASE_URL: databaseUrl, API_ALLOWED_ORIGINS }), /API_ALLOWED_ORIGINS/);
  }
});
