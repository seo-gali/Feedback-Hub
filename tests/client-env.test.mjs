import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { build } from 'vite';

test('Admin·Widget 브라우저 빌드에 서버 환경 검사값 미포함', async () => {
  const markers = {
    ADMIN_ID: 'server_only_admin_id_canary',
    ADMIN_PW: 'server_only_admin_password_canary',
    FEEDBACK_INTEGRATION_SECRET_BOILEROPS: 'server_only_jwt_canary',
    DATABASE_URL: 'postgresql://canary:server_only_db_canary@127.0.0.1/canary',
    MAINTENANCE_DATABASE_URL: 'postgresql://canary:server_only_maintenance_canary@127.0.0.1/canary'
  };
  const publicUrl = 'https://public-env-canary.invalid';
  Object.assign(process.env, markers, { VITE_FEEDBACK_API_BASE_URL: publicUrl });
  for (const directory of ['apps/admin', 'packages/widget']) {
    const result = await build({
      root: resolve(directory), configFile: resolve(directory, 'vite.config.ts'),
      envDir: false, logLevel: 'silent', build: { write: false }
    });
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((entry) => entry.output);
    assert.ok(outputs.length > 0);
    const contents = outputs.map((entry) => entry.type === 'chunk' ? entry.code : Buffer.from(entry.source).toString('utf8')).join('\n');
    for (const [name, value] of Object.entries(markers)) {
      assert.ok(!contents.includes(value), `${directory}: ${name} 검사값이 브라우저 출력에 포함됨`);
    }
    if (directory === 'apps/admin') assert.ok(contents.includes(publicUrl), '공개 변수 주입의 양성 대조 실패');
  }
});
