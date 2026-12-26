import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { readBackupConfig, verifyBackup, backupPlan } from '../scripts/backup.mjs';

const base = parseEnv(await readFile('.env.example', 'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(change = value => value) {
  const root = resolve(process.env.HUB_TEST_TEMP ?? '.local', 'backup-unit-' + randomUUID()); await mkdir(root, { recursive: true });
  const bytes = Buffer.from('unit-only archive integrity fixture');
  await writeFile(resolve(root, 'database.dump'), bytes, { flag: 'wx' });
  const manifest = change({ schemaVersion: 1, backupId: '20261126T030000000Z_' + randomUUID().replaceAll('-', '').slice(0, 12), postgresMajor: 17,
    files: [{ path: 'database.dump', sizeBytes: bytes.length, sha256: digest(bytes) }], databaseState: { tables: [] } });
  const serialized = Buffer.from(JSON.stringify(manifest)), hash = digest(serialized);
  await writeFile(resolve(root, 'manifest.json'), serialized, { flag: 'wx' });
  await writeFile(resolve(root, 'COMPLETE.json'), JSON.stringify({ backupId: manifest.backupId, manifestSha256: hash }), { flag: 'wx' });
  return { root, hash, bytes };
}

test('백업 시간·시간대·보존·경로 및 활성화 설정 검증', () => {
  const config = readBackupConfig(base);
  assert.equal(config.frequency, 'daily'); assert.equal(config.time, '03:00');
  assert.equal(config.timeZone, 'Asia/Seoul'); assert.equal(config.retentionDays, 30);
  assert.equal(config.externalRoot, null); assert.equal(config.scheduleEnabled, false);
  const canary = 'secret-canary-' + randomUUID();
  for (const [name, values] of Object.entries({ BACKUP_FREQUENCY: ['', 'weekly'], BACKUP_TIME: ['24:00', '03:60', '3:00'],
    BACKUP_TIME_ZONE: ['', canary], BACKUP_RETENTION_DAYS: ['0', '-1', '1.5', '9007199254740992'],
    BACKUP_SCHEDULE_ENABLED: ['', 'yes'], BACKUP_LOCAL_DIR: ['.local/storage', '..'], BACKUP_EXTERNAL_DIR: ['relative-path', 'https://user:' + canary + '@host'] })) {
    for (const value of values) assert.throws(() => readBackupConfig({ ...base, [name]: value }), error => !error.message.includes(canary));
  }
});

test('봉인 해시·덤프 변조·명시적 기대 해시·경로 이탈·중복 거부', async () => {
  const good = await fixture();
  assert.equal((await verifyBackup(good.root, good.hash)).files.length, 1);
  await assert.rejects(verifyBackup(good.root), { code: 'BACKUP_EXPECTED_HASH_REQUIRED' });
  await assert.rejects(verifyBackup(good.root, '0'.repeat(64)), { code: 'BACKUP_MANIFEST_INTEGRITY' });
  await writeFile(resolve(good.root, 'database.dump'), Buffer.alloc(good.bytes.length));
  await assert.rejects(verifyBackup(good.root, good.hash), { code: 'BACKUP_INTEGRITY' });
  const traversal = await fixture(manifest => ({ ...manifest, files: [...manifest.files, { path: 'assets/../../outside', sizeBytes: 1, sha256: '0'.repeat(64) }] }));
  await assert.rejects(verifyBackup(traversal.root, traversal.hash), { code: 'BACKUP_PATH_INVALID' });
  const duplicate = await fixture(manifest => ({ ...manifest, files: [...manifest.files, ...manifest.files] }));
  await assert.rejects(verifyBackup(duplicate.root, duplicate.hash), { code: 'BACKUP_MANIFEST_INVALID' });
});

test('외부 경로 미확정 시 예약 차단과 실패 종료·비밀값 비노출', async () => {
  const config = readBackupConfig(base), plan = await backupPlan(config);
  assert.equal(plan.readyForSchedulerRegistration, false); assert.equal(plan.schedulerRegistered, false); assert.equal(plan.automaticDeletion, false);
  assert.equal((await backupPlan(readBackupConfig({ ...base, BACKUP_SCHEDULE_ENABLED: 'true' }))).readyForSchedulerRegistration, false);
  const root = resolve(process.env.HUB_TEST_TEMP ?? '.local', 'backup-cli-test-' + randomUUID()), secret = 'test-only-' + randomUUID();
  const env = { ...process.env, ...base, BACKUP_LOCAL_DIR: root, BACKUP_PG_MANIFEST_SHA256: '0'.repeat(64), ADMIN_PW: secret };
  for (const args of [['create', '--scheduled'], ['create']]) {
    const child = spawnSync(process.execPath, ['scripts/backup.mjs', ...args], { env: { ...env, BACKUP_SCHEDULE_ENABLED: 'true' }, encoding: 'utf8', windowsHide: true });
    assert.equal(child.status, 1); assert.ok(!child.stdout.includes(secret) && !child.stderr.includes(secret));
    assert.match(child.stderr, /BACKUP_SCHEDULE_NOT_READY|BACKUP_TOOL_INTEGRITY/);
  }
  const { readdir } = await import('node:fs/promises');
  const records = (await readdir(root)).filter(name => name.endsWith('.result.json'));
  assert.equal(records.length, 1);
  const result = JSON.parse(await readFile(resolve(root, records[0])));
  assert.equal(result.passed, false); assert.equal(result.errorCode, 'BACKUP_TOOL_INTEGRITY'); assert.deepEqual(result.commands, []);
});
