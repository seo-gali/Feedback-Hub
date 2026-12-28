import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { build } from 'vite';

test('개발용 .env가 있어도 Admin은 운영용 React로 빌드', async (t) => {
  const envDir = await mkdtemp(join(tmpdir(), 'feedback-env-'));
  t.after(() => rm(envDir, { recursive: true }));
  await writeFile(join(envDir, '.env'), 'NODE_ENV=development\n');
  const saved = { NODE_ENV: process.env.NODE_ENV, VITE_USER_NODE_ENV: process.env.VITE_USER_NODE_ENV };
  delete process.env.NODE_ENV; delete process.env.VITE_USER_NODE_ENV;
  t.after(() => { for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value; });
  const result = await build({ root: resolve('apps/admin'), configFile: resolve('apps/admin/vite.config.ts'), envDir, logLevel: 'silent', build: { write: false } });
  const code = result.output.filter((entry) => entry.type === 'chunk').map((entry) => entry.code).join('\n');
  assert.ok(code.length > 0);
  assert.ok(!code.includes('jsxDEV'), 'React 개발용 코드가 포함됨');
});
