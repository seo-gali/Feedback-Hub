import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

test('Windows PowerShell에서 Docker 확인 실패 시 .env 생성 전 중단', { skip: process.platform !== 'win32' }, (t) => {
  const fixture = mkdtempSync(fileURLToPath(new URL('./.setup-fixture-', import.meta.url)));
  const scripts = join(fixture, 'scripts');
  mkdirSync(scripts);
  const script = join(scripts, 'setup.ps1');
  t.after(() => {
    unlinkSync(script);
    rmdirSync(scripts);
    rmdirSync(fixture);
  });
  copyFileSync(fileURLToPath(new URL('../scripts/setup.ps1', import.meta.url)), script);

  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    'function docker { $global:LASTEXITCODE = 1 }; & $env:FEEDBACK_TEST_SETUP_PATH'
  ], {
    encoding: 'utf8',
    env: { ...process.env, FEEDBACK_TEST_SETUP_PATH: script }
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Docker Context/);
  assert.equal(existsSync(join(fixture, '.env')), false);
  assert.equal(existsSync(join(fixture, 'package-lock.json')), false);
});
