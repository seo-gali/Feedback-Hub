import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import { parseEnv } from 'node:util';
import { sanitizeSnapshot, snapshotHtml } from '@feedback-hub/contracts';
import { assertRuntimeDatabaseRole } from '../apps/api/dist/db.js';
import { createBackup, restoreBackup, verifyBackup, readBackupConfig, backupPlan } from '../scripts/backup.mjs';

test('실제 PostgreSQL·첨부의 스냅샷 백업·격리 복원·실패 보존', async t => {
  assert.equal(process.env.BACKUP_INTEGRATION_TEST, 'true', '새 격리 복원 DB 생성과 검증 자료 보존을 명시해 주세요.');
  const env = parseEnv(await readFile('.env', 'utf8'));
  assert.notEqual(env.NODE_ENV, 'production');
  const source = new URL(env.MAINTENANCE_DATABASE_URL);
  assert.equal(source.hostname, '127.0.0.1');
  const config = readBackupConfig(env), prefix = '.local/backup-integration-' + randomUUID(), checks = [], commands = [];
  const runtime = new pg.Pool({ connectionString: env.DATABASE_URL });
  t.after(() => runtime.end());
  const roleBefore = await assertRuntimeDatabaseRole(runtime);
  const sourcePool = new pg.Pool({ connectionString: source.href });
  t.after(() => sourcePool.end());
  const sourceRows = async () => (await sourcePool.query(`SELECT (SELECT count(*) FROM feedback)::int AS feedback,(SELECT count(*) FROM feedback_comments)::int AS comments,(SELECT count(*) FROM feedback_assets)::int AS assets`)).rows[0];
  const before = await sourceRows();
  const results = [];
  for (const name of (await readdir(config.localRoot)).filter(name => name.endsWith('.result.json')).sort()) {
    const result = JSON.parse(await readFile(resolve(config.localRoot, name)));
    if (result.passed && result.localVerified) results.push(result);
  }
  const original = results.at(-1); assert.ok(original, '먼저 npm run backup:create를 실행해 주세요.');
  const originalManifest = await verifyBackup(original.directory, original.manifestSha256);
  assert.equal(originalManifest.database, decodeURIComponent(source.pathname.slice(1)));
  let first, second, snapshotBackup, externalBackup;

  await t.test('기존 실제 DB 백업 봉인·모든 테이블·새 DB 복원', async () => {
    first = await restoreBackup(config, original.directory, original.manifestSha256);
    assert.equal(first.passed, true); assert.equal(first.dataEqual, true); assert.equal(first.schemaEqual, true);
    assert.notEqual(first.targetDatabase, originalManifest.database);
    commands.push(...first.commands);
    checks.push({ name: 'actual_source_restore', tables: first.tables, assets: first.assets, dataEqual: true, schemaEqual: true });
  });
  assert.ok(first?.passed);
  const cloneUrl = new URL(source); cloneUrl.pathname = '/' + first.targetDatabase;
  const clone = new pg.Pool({ connectionString: cloneUrl.href });
  t.after(() => clone.end());
  const manifestBytes = await readFile('docs/results/15-pg-client-hashes.json');
  assert.equal(createHash('sha256').update(manifestBytes).digest('hex'), 'b5d113b27787dedf0e96006952595b3d246e639f26df7b64cebfb6f2917c742c');
  const imageFixture = JSON.parse(manifestBytes).image_fixture, png = await readFile(imageFixture.path);
  assert.equal(createHash('sha256').update(png).digest('hex'), imageFixture.sha256);
  const assetsRoot = resolve(first.restoreDirectory, 'assets');
  const user = (await clone.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id', ['backup-test-' + randomUUID(), '백업 검증 사용자'])).rows[0].id;
  const project = (await clone.query('INSERT INTO projects(project_key,name) VALUES($1,$1) RETURNING id', ['backup-test-' + randomUUID()])).rows[0].id;
  const addFeedback = async () => (await clone.query("INSERT INTO feedback(project_id,requester_id,kind,title,content) VALUES($1,$2,'other','test-only backup','백업 검증 본문') RETURNING id", [project, user])).rows[0].id;
  const addAsset = async (feedback, bytes, mime) => {
    const key = feedback + '/' + randomUUID(), path = resolve(assetsRoot, key);
    await mkdir(resolve(path, '..'), { recursive: true }); await writeFile(path, bytes, { flag: 'wx' });
    await clone.query(`INSERT INTO feedback_assets(feedback_id,uploaded_by,object_key,original_filename,content_type,size_bytes,sha256,kind)
      VALUES($1,$2,$3,'test-only backup asset',$4,$5,$6,'attachment')`, [feedback, user, key, mime, bytes.length, createHash('sha256').update(bytes).digest('hex')]);
    return key;
  };
  const feedback = await addFeedback();
  const imageKey = await addAsset(feedback, png, 'image/png');
  const dom = sanitizeSnapshot({ type: 0, childNodes: [{ type: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, textContent: '백업 정합성 검증 자료' }] }] });
  const domKey = await addAsset(feedback, Buffer.from(JSON.stringify(dom)), 'application/json');
  const htmlKey = await addAsset(feedback, Buffer.from(snapshotHtml(dom)), 'text/html');
  await clone.query("INSERT INTO feedback_snapshots(feedback_id,screenshot_object_key,dom_object_key,static_html_object_key,capture_status) VALUES($1,$2,$3,$4,'partial')", [feedback, imageKey, domKey, htmlKey]);
  await clone.query("INSERT INTO feedback_comments(feedback_id,author_id,content,client_submission_id) VALUES($1,$2,'검증 댓글',$3)", [feedback, user, randomUUID()]);
  const cloneEnv = { ...env, MAINTENANCE_DATABASE_URL: cloneUrl.href, PRIVATE_STORAGE_DIR: assetsRoot, BACKUP_LOCAL_DIR: prefix + '/backups', BACKUP_EXTERNAL_DIR: '', BACKUP_SCHEDULE_ENABLED: 'false' };
  const cloneConfig = readBackupConfig(cloneEnv);
  const baseAssetCount = first.assets;

  await t.test('DB 스냅샷 이후 쓰기와 PNG·DOM·HTML 복원 시점 분리', async () => {
    snapshotBackup = await createBackup(cloneConfig, async event => {
      assert.equal(event.stage, 'snapshot');
      const late = await addFeedback(); await addAsset(late, png, 'image/png');
    });
    const manifest = await verifyBackup(snapshotBackup.directory, snapshotBackup.manifestSha256);
    assert.equal(manifest.files.length, baseAssetCount + 4);
    assert.equal(Number((await clone.query('SELECT count(*) FROM feedback_assets')).rows[0].count), baseAssetCount + 4);
    second = await restoreBackup(cloneConfig, snapshotBackup.directory, snapshotBackup.manifestSha256);
    assert.equal(second.assets, baseAssetCount + 3); assert.equal(second.dataEqual, true); assert.equal(second.schemaEqual, true);
    commands.push(...snapshotBackup.commands, ...second.commands);
    checks.push({ name: 'consistent_snapshot_with_concurrent_write', includedFixtureAssets: 3, excludedLaterAssets: 1, dataEqual: true, schemaEqual: true });
  });
  assert.ok(second?.passed);
  const secondUrl = new URL(source); secondUrl.pathname = '/' + second.targetDatabase;
  const healthyEnv = { ...cloneEnv, MAINTENANCE_DATABASE_URL: secondUrl.href, PRIVATE_STORAGE_DIR: resolve(second.restoreDirectory, 'assets') };

  await t.test('외부 경로 복사 코드·사후 해시 검사·예약 비활성 유지', async () => {
    const externalConfig = readBackupConfig({ ...healthyEnv, BACKUP_EXTERNAL_DIR: resolve(prefix, 'external-fixture') });
    externalBackup = await createBackup(externalConfig);
    assert.equal(externalBackup.external.verified, true);
    await verifyBackup(resolve(externalConfig.externalRoot, externalBackup.backupId), externalBackup.manifestSha256);
    const plan = await backupPlan(externalConfig);
    assert.equal(plan.externalVerified, true); assert.equal(plan.readyForSchedulerRegistration, false); assert.equal(plan.schedulerRegistered, false);
    commands.push(...externalBackup.commands);
    checks.push({ name: 'configured_destination_copy', destinationIsLocalFixture: true, externalServiceVerified: false, copiedFilesHashEqual: true, schedulerRegistered: false });
  });

  await t.test('실제 pg_dump 실패·종료 코드와 기존 정상 백업 보존', async () => {
    const failureConfig = readBackupConfig(healthyEnv);
    await assert.rejects(createBackup(failureConfig, async event => {
      await mkdir(resolve(failureConfig.localRoot, event.backupId + '.partial', 'database.dump'));
    }), error => {
      assert.equal(error.code, 'BACKUP_NATIVE_FAILED'); assert.equal(error.result.passed, false);
      assert.equal(error.result.commands[0].exitCode, 1); commands.push(...error.result.commands);
      return true;
    });
    await verifyBackup(original.directory, original.manifestSha256);
    await verifyBackup(snapshotBackup.directory, snapshotBackup.manifestSha256);
    checks.push({ name: 'real_native_failure', nativeExitCode: 1, previousGoodBackupPreserved: true });
  });

  await t.test('누락 첨부와 외부 저장 경로 오류 감지·완료 백업 유지', async () => {
    const missing = readBackupConfig({ ...healthyEnv, PRIVATE_STORAGE_DIR: prefix + '/missing-assets' });
    await assert.rejects(createBackup(missing), error => error.code === 'ENOENT' && !error.result.passed);
    const conflict = resolve(prefix, 'destination-is-file'); await writeFile(conflict, 'test-only destination conflict', { flag: 'wx' });
    const blocked = readBackupConfig({ ...healthyEnv, BACKUP_EXTERNAL_DIR: conflict });
    await assert.rejects(createBackup(blocked), error => error.code === 'BACKUP_DIRECTORY_UNSAFE' && error.result.localVerified && !error.result.passed);
    await verifyBackup(snapshotBackup.directory, snapshotBackup.manifestSha256);
    checks.push({ name: 'missing_asset_and_external_failure', failuresDetected: 2, partialNotDeclaredComplete: true, previousGoodBackupPreserved: true });
  });

  await t.test('변조 검증 복사본의 복원 차단·기존 DB 덮어쓰기 없음', async () => {
    const target = resolve(prefix, 'tamper-fixture');
    await cp(snapshotBackup.directory, target, { recursive: true, force: false, errorOnExist: true });
    const dump = await readFile(resolve(target, 'database.dump')); dump[0] ^= 1; await writeFile(resolve(target, 'database.dump'), dump);
    const count = async () => Number((await sourcePool.query("SELECT count(*) FROM pg_database WHERE datname LIKE 'feedback_backup_restore_%'")).rows[0].count);
    const before = await count();
    await assert.rejects(restoreBackup(cloneConfig, target, snapshotBackup.manifestSha256), { code: 'BACKUP_INTEGRITY' });
    assert.equal(await count(), before);
    await verifyBackup(snapshotBackup.directory, snapshotBackup.manifestSha256);
    checks.push({ name: 'tampered_copy_restore_blocked', newDatabaseCreated: false, goodBackupUnchanged: true });
  });

  await t.test('백업 중복 실행 차단·기존 런타임 권한 분리 유지', async () => {
    const blocker = new pg.Client({ connectionString: secondUrl.href }); await blocker.connect();
    try {
      await blocker.query("SELECT pg_advisory_lock(hashtextextended('feedback-hub-backup',0))");
      await assert.rejects(createBackup(readBackupConfig(healthyEnv)), { code: 'BACKUP_ALREADY_RUNNING' });
    } finally { await blocker.end(); }
    const roleAfter = await assertRuntimeDatabaseRole(runtime); assert.deepEqual(roleAfter, roleBefore);
    const restoredRuntimeUrl = new URL(env.DATABASE_URL); restoredRuntimeUrl.pathname = '/' + second.targetDatabase;
    const ungranted = new pg.Pool({ connectionString: restoredRuntimeUrl.href });
    try { await assert.rejects(ungranted.query('SELECT 1 FROM feedback'), { code: '42501' }); } finally { await ungranted.end(); }
    assert.deepEqual(await sourceRows(), before);
    assert.equal((await backupPlan(config)).externalConfigured, false);
    checks.push({ name: 'concurrent_backup_and_runtime_roles', sourceRowsUnchanged: true, runtimeRoleUnchanged: true, restoredTablesNotGrantedToApi: true });
  });
  assert.equal(checks.length, 7);
  await writeFile('docs/results/19-backup-integration.json', JSON.stringify({ passed: true, checks, commands, sourceTables: first.tables, sourceAssets: first.assets,
    sourceDataUnchanged: true, retainedRestoreDatabases: [first.targetDatabase, second.targetDatabase],
    fixtureRoot: prefix, realExternalDestinationVerified: false, scheduledTaskRegistered: false, backupsDeleted: false, secretsPrinted: false }, null, 2));
  await writeFile(resolve(prefix, 'validated-backup.json'), JSON.stringify({ directory: snapshotBackup.directory, manifestSha256: snapshotBackup.manifestSha256 }, null, 2));
});
