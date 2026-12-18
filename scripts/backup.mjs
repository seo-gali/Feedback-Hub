import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, open, readFile, readdir, rename } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { resolve, dirname, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { parse } from 'dotenv';
import { privateStorageRoot, readStoredAsset } from '../apps/api/dist/asset-storage.js';
import { readMaintenanceDatabaseUrl } from '../apps/api/dist/config.js';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const id = () => new Date().toISOString().replace(/[-:.]/g, '') + '_' + randomUUID().replaceAll('-', '').slice(0, 12);
const quote = value => '"' + value.replaceAll('"', '""') + '"';
const assetKey = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;
const digestPattern = /^[0-9a-f]{64}$/i;
const within = (parent, child) => child === parent || child.startsWith(parent + sep);
export class BackupError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const requireValue = (condition, code) => { if (!condition) throw new BackupError(code); };

export function readBackupConfig(env) {
  requireValue(env.BACKUP_FREQUENCY === 'daily', 'BACKUP_FREQUENCY_INVALID');
  requireValue(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(env.BACKUP_TIME ?? ''), 'BACKUP_TIME_INVALID');
  try { new Intl.DateTimeFormat('en', { timeZone: env.BACKUP_TIME_ZONE }).format(); }
  catch { throw new BackupError('BACKUP_TIME_ZONE_INVALID'); }
  requireValue(Boolean(env.BACKUP_TIME_ZONE), 'BACKUP_TIME_ZONE_INVALID');
  const retentionDays = Number(env.BACKUP_RETENTION_DAYS);
  requireValue(/^\d+$/.test(env.BACKUP_RETENTION_DAYS ?? '') && Number.isSafeInteger(retentionDays) && retentionDays > 0, 'BACKUP_RETENTION_INVALID');
  requireValue(['true', 'false'].includes(env.BACKUP_SCHEDULE_ENABLED), 'BACKUP_SCHEDULE_FLAG_INVALID');
  requireValue(Boolean(env.BACKUP_LOCAL_DIR), 'BACKUP_LOCAL_DIR_REQUIRED');
  const localRoot = resolve(workspace, env.BACKUP_LOCAL_DIR);
  requireValue(within(resolve(workspace, '.local'), localRoot) && localRoot !== resolve(workspace, '.local'), 'BACKUP_LOCAL_DIR_INVALID');
  const storage = privateStorageRoot(env);
  requireValue(!within(storage, localRoot) && !within(localRoot, storage), 'BACKUP_STORAGE_OVERLAP');
  let externalRoot = null;
  if (env.BACKUP_EXTERNAL_DIR?.trim()) {
    requireValue(isAbsolute(env.BACKUP_EXTERNAL_DIR) && !/[\r\n]/.test(env.BACKUP_EXTERNAL_DIR), 'BACKUP_EXTERNAL_DIR_INVALID');
    externalRoot = resolve(env.BACKUP_EXTERNAL_DIR);
    requireValue(!within(localRoot, externalRoot) && !within(externalRoot, localRoot) && !within(storage, externalRoot) && !within(externalRoot, storage), 'BACKUP_STORAGE_OVERLAP');
  }
  return { env, localRoot, externalRoot, storage, retentionDays, frequency: env.BACKUP_FREQUENCY, time: env.BACKUP_TIME,
    timeZone: env.BACKUP_TIME_ZONE, scheduleEnabled: env.BACKUP_SCHEDULE_ENABLED === 'true' };
}

async function directory(path, create = false) {
  const parent = dirname(path);
  if (parent !== path) await directory(parent, create);
  let stat;
  try { stat = await lstat(path); }
  catch (error) {
    if (!create || error.code !== 'ENOENT') throw error;
    await mkdir(path, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    stat = await lstat(path);
  }
  requireValue(stat.isDirectory() && !stat.isSymbolicLink(), 'BACKUP_DIRECTORY_UNSAFE');
}

async function writeNew(path, bytes) {
  await directory(dirname(path), true);
  const file = await open(path, 'wx', 0o600);
  try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
}

async function fileInfo(path) {
  await directory(dirname(path));
  const stat = await lstat(path);
  requireValue(stat.isFile() && !stat.isSymbolicLink(), 'BACKUP_FILE_UNSAFE');
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  const after = await lstat(path);
  requireValue(after.size === stat.size && after.ino === stat.ino && after.mtimeMs === stat.mtimeMs, 'BACKUP_FILE_CHANGED');
  return { sizeBytes: stat.size, sha256: hash.digest('hex') };
}

async function checkedBytes(path, expected) {
  const info = await fileInfo(path);
  requireValue(info.sizeBytes === expected.sizeBytes && info.sha256 === expected.sha256, 'BACKUP_INTEGRITY');
  const bytes = await readFile(path);
  requireValue(bytes.length === expected.sizeBytes && sha256(bytes) === expected.sha256, 'BACKUP_INTEGRITY');
  return bytes;
}

async function copyChecked(source, destination, expected) {
  const original = await fileInfo(source);
  requireValue(original.sizeBytes === expected.sizeBytes && original.sha256 === expected.sha256, 'BACKUP_INTEGRITY');
  await directory(dirname(destination), true);
  const file = await open(destination, 'wx', 0o600), hash = createHash('sha256');
  let size = 0;
  try {
    for await (const bytes of createReadStream(source)) {
      hash.update(bytes); size += bytes.length;
      let offset = 0;
      while (offset < bytes.length) offset += (await file.write(bytes, offset, bytes.length - offset)).bytesWritten;
    }
    await file.sync();
  } finally { await file.close(); }
  requireValue(size === expected.sizeBytes && hash.digest('hex') === expected.sha256, 'BACKUP_INTEGRITY');
  const copied = await fileInfo(destination);
  requireValue(copied.sizeBytes === expected.sizeBytes && copied.sha256 === expected.sha256, 'BACKUP_INTEGRITY');
}

async function verifyTools(env) {
  requireValue(Boolean(env.BACKUP_PG_MANIFEST) && digestPattern.test(env.BACKUP_PG_MANIFEST_SHA256 ?? ''), 'BACKUP_TOOL_CONFIG_REQUIRED');
  const bytes = await readFile(resolve(workspace, env.BACKUP_PG_MANIFEST));
  requireValue(sha256(bytes) === env.BACKUP_PG_MANIFEST_SHA256.toLowerCase(), 'BACKUP_TOOL_INTEGRITY');
  const manifest = JSON.parse(bytes);
  requireValue(manifest.schema_version === 1 && manifest.resources?.length > 0, 'BACKUP_TOOL_MANIFEST_INVALID');
  for (const resource of manifest.resources) {
    const actual = await fileInfo(resolve(workspace, resource.path));
    requireValue(actual.sizeBytes === resource.size_bytes && actual.sha256 === resource.sha256.toLowerCase(), 'BACKUP_TOOL_INTEGRITY');
  }
  if (manifest.containers) {
    requireValue(Object.hasOwn(manifest.containers,env.BACKUP_PG_CONTAINER ?? ''),'BACKUP_CONTAINER_REQUIRED');
    return manifest;
  }
  for (const name of ['pg_dump.exe', 'pg_restore.exe']) requireValue(manifest.resources.some(resource => resolve(resource.path) === resolve(manifest.directory, name)), 'BACKUP_TOOL_MANIFEST_INVALID');
  return manifest;
}

function sourceUrl(config) {
  const url = new URL(readMaintenanceDatabaseUrl(config.env));
  requireValue(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'BACKUP_LOCAL_DATABASE_REQUIRED');
  return url;
}

async function dockerConnection(tools, env) {
  const pipes = (await readdir('\\\\.\\pipe\\')).filter(p=>/^dockslate_engine_S-[0-9-]+$/.test(p));
  requireValue(pipes.length <= 1, 'BACKUP_ENGINE_AMBIGUOUS');
  if (pipes.length) return {
    cli: resolve(workspace, tools.resources[0].path), host: ['--host','npipe:////./pipe/'+pipes[0]]
  };
  const cli = resolve(env.SystemRoot, 'System32/wsl.exe');
  const binary = await fileInfo(cli);
  requireValue(binary.sizeBytes === 274432 && binary.sha256 === '51d92e6e565162f4a84f2c9b34cc320ae24f3d5a2c6141fac4b8d122b05146fc', 'BACKUP_WSL_INTEGRITY');
  const prefix = ['-d','DockSlate','--exec'];
  const result = spawnSync(cli,[...prefix,'sha256sum','/usr/bin/docker'],{env,windowsHide:true,encoding:'utf8',timeout:30000});
  requireValue(result.status === 0, 'BACKUP_ENGINE_ACCESS');
  requireValue(result.stdout.trim() === '5fbf1d65d05315a4e89f561fee89731cec1f95094b86a56fac47e240edbf7bac  /usr/bin/docker', 'BACKUP_WSL_DOCKER_INTEGRITY');
  return {cli,host:[...prefix,'/usr/bin/docker','--host','unix:///var/run/docker.sock'],wsl:true};
}

async function native(config, name, args, database, commands) {
  const tools = await verifyTools(config.env), url = sourceUrl(config);
  const env = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
  Object.assign(env, { PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database, PGAPPNAME: 'feedback-hub-backup', PGCONNECT_TIMEOUT: '5' });
  let file, child;
  if (tools.containers) {
    const target = config.env.BACKUP_PG_CONTAINER, expected = tools.containers[target];
    const {cli,host,wsl} = await dockerConnection(tools,env);
    const inspect = spawnSync(cli,[...host,'inspect','--format','{{.Id}} {{.Image}} {{json .NetworkSettings.Ports}}',target],
      {env,windowsHide:true,encoding:'utf8',timeout:60000});
    requireValue(inspect.status === 0,'BACKUP_ENGINE_ACCESS');
    const [id,image,ports] = inspect.stdout.trim().split(' ');
    requireValue(image === expected.image && JSON.parse(ports)['5432/tcp']?.some(p=>p.HostIp === url.hostname && p.HostPort === url.port),'BACKUP_CONTAINER_MISMATCH');
    if (wsl) env.WSLENV = 'PGPASSWORD/u:PGUSER/u:PGDATABASE/u';
    const dump = name === 'pg_dump';
    const path = args.at(-1);
    requireValue(digestPattern.test(expected[name]) && (!dump || path.startsWith('--file=')),'BACKUP_TOOL_MANIFEST_INVALID');
    const command = 'set -eu; tool=/usr/local/bin/'+name+'; echo "'+expected[name]+'  $tool" | sha256sum -c - >/dev/null; exec "$tool" "$@"';
    const parameters = [...host,'exec',...(!dump ? ['-i'] : []),'-e','PGPASSWORD','-e','PGUSER','-e','PGDATABASE','-e','PGHOST=127.0.0.1','-e','PGCONNECT_TIMEOUT=5',id,'sh','-c',command,'backup',...args.slice(0,-1)];
    file = await open(dump ? path.slice(7) : path,dump ? 'wx' : 'r',0o600);
    try { child = spawn(cli,parameters,{env,windowsHide:true,stdio:dump ? ['ignore',file.fd,'pipe'] : [file.fd,'pipe','pipe']}); }
    finally { await file.close(); }
  } else {
    child = spawn(resolve(tools.directory, name + '.exe'), args, { cwd: tools.directory, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  let stderr = '', stdout = '', timedOut = false;
  child.stderr.on('data', bytes => { if (stderr.length < 1048576) stderr += bytes; });
  child.stdout?.on('data', bytes => { if (stdout.length < 1048576) stdout += bytes; });
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, 240000);
  let code;
  try { code = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done); }); }
  finally { clearTimeout(timer); }
  commands.push({ tool: name, exitCode: code, timedOut });
  requireValue(code === 0 && !timedOut, timedOut ? 'BACKUP_TOOL_TIMEOUT' : /password|authentication/i.test(stderr) ? 'BACKUP_AUTHENTICATION' : 'BACKUP_NATIVE_FAILED');
  return stdout.trim();
}

async function inspectDatabase(client) {
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const names = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(row => row.tablename);
  const tables = [];
  for (const name of names) {
    const hash = createHash('sha256'); let rows = 0;
    await client.query(`DECLARE backup_cursor NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS serialized FROM public.${quote(name)} t ORDER BY to_jsonb(t)::text COLLATE "C"`);
    for (;;) {
      const batch = (await client.query('FETCH FORWARD 100 FROM backup_cursor')).rows;
      if (!batch.length) break;
      for (const row of batch) { hash.update(row.serialized); hash.update('\n'); rows++; }
    }
    await client.query('CLOSE backup_cursor'); tables.push({ name, rows, sha256: hash.digest('hex') });
  }
  const columns = (await client.query("SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default,identity_generation FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  const constraints = (await client.query("SELECT c.relname AS table_name,k.conname,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,k.conname")).rows;
  const indexes = (await client.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname")).rows;
  return { tables, schemaSha256: sha256(Buffer.from(JSON.stringify({ columns, constraints, indexes }))) };
}

export async function verifyBackup(root, expectedManifestSha256) {
  requireValue(digestPattern.test(expectedManifestSha256 ?? ''), 'BACKUP_EXPECTED_HASH_REQUIRED');
  await directory(root);
  await fileInfo(resolve(root, 'manifest.json')); await fileInfo(resolve(root, 'COMPLETE.json'));
  const bytes = await readFile(resolve(root, 'manifest.json'));
  requireValue(sha256(bytes) === expectedManifestSha256.toLowerCase(), 'BACKUP_MANIFEST_INTEGRITY');
  const manifest = JSON.parse(bytes), complete = JSON.parse(await readFile(resolve(root, 'COMPLETE.json')));
  requireValue(/^\d{8}T\d{9}Z_[a-f0-9]{12}$/.test(manifest.backupId) && [17,18].includes(manifest.postgresMajor) && Array.isArray(manifest.databaseState?.tables), 'BACKUP_MANIFEST_INVALID');
  requireValue(manifest.schemaVersion === 1 && manifest.backupId === complete.backupId && complete.manifestSha256 === expectedManifestSha256.toLowerCase(), 'BACKUP_INCOMPLETE');
  requireValue(Array.isArray(manifest.files) && manifest.files.length > 0 && manifest.files.filter(file => file.path === 'database.dump').length === 1, 'BACKUP_MANIFEST_INVALID');
  const paths = new Set();
  for (const file of manifest.files) {
    requireValue(typeof file.path === 'string' && (file.path === 'database.dump' || (file.path.startsWith('assets/') && assetKey.test(file.path.slice(7)))), 'BACKUP_PATH_INVALID');
    requireValue(!paths.has(file.path) && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes > 0 && digestPattern.test(file.sha256), 'BACKUP_MANIFEST_INVALID');
    paths.add(file.path);
    const actual = await fileInfo(resolve(root, file.path));
    requireValue(actual.sizeBytes === file.sizeBytes && actual.sha256 === file.sha256, 'BACKUP_INTEGRITY');
  }
  return manifest;
}

async function replicate(config, root, manifestSha256) {
  const manifest = await verifyBackup(root, manifestSha256);
  await directory(config.externalRoot, true);
  const staging = resolve(config.externalRoot, manifest.backupId + '.partial'), target = resolve(config.externalRoot, manifest.backupId);
  await mkdir(staging, { mode: 0o700 });
  for (const file of manifest.files) await copyChecked(resolve(root, file.path), resolve(staging, file.path), file);
  const bytes = await readFile(resolve(root, 'manifest.json'));
  requireValue(sha256(bytes) === manifestSha256, 'BACKUP_MANIFEST_INTEGRITY');
  await writeNew(resolve(staging, 'manifest.json'), bytes);
  await writeNew(resolve(staging, 'COMPLETE.json'), await readFile(resolve(root, 'COMPLETE.json')));
  await verifyBackup(staging, manifestSha256);
  await rename(staging, target);
  await verifyBackup(target, manifestSha256);
  return { verified: true, destinationFingerprint: sha256(Buffer.from(config.externalRoot)), backupId: manifest.backupId };
}

export async function createBackup(config, onProgress = () => {}) {
  const backupId = id(), commands = [], result = { backupId, passed: false, stage: 'preflight', commands, secretsPrinted: false };
  await directory(config.localRoot, true);
  const staging = resolve(config.localRoot, backupId + '.partial'), target = resolve(config.localRoot, backupId);
  let pool, client;
  try {
    await mkdir(staging, { mode: 0o700 });
    const tools = await verifyTools(config.env);
    const url = sourceUrl(config);
    pool = new pg.Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 5000 });
    pool.on('error', () => {});
    client = await pool.connect(); client.on('error', () => {});
    requireValue((await client.query("SELECT pg_try_advisory_lock(hashtextextended('feedback-hub-backup',0)) AS acquired")).rows[0].acquired, 'BACKUP_ALREADY_RUNNING');
    const postgresMajor = Number((await client.query('SHOW server_version')).rows[0].server_version.split('.')[0]);
    requireValue([17,18].includes(postgresMajor) && postgresMajor === (tools.containers?.[config.env.BACKUP_PG_CONTAINER]?.major ?? 17), 'BACKUP_SERVER_VERSION');
    result.stage = 'snapshot';
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const exported = (await client.query('SELECT pg_export_snapshot() AS snapshot')).rows[0].snapshot;
    const databaseState = await inspectDatabase(client);
    const assets = (await client.query('SELECT object_key,size_bytes,sha256 FROM feedback_assets ORDER BY id')).rows;
    await onProgress({ stage: 'snapshot', backupId });
    result.stage = 'dump';
    await native(config, 'pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--snapshot=' + exported, '--file=' + resolve(staging, 'database.dump')], decodeURIComponent(url.pathname.slice(1)), commands);
    const files = [{ path: 'database.dump', ...await fileInfo(resolve(staging, 'database.dump')) }];
    result.stage = 'assets';
    for (const asset of assets) {
      requireValue(assetKey.test(asset.object_key), 'BACKUP_PATH_INVALID');
      const bytes = await readStoredAsset(config.storage, asset);
      const file = { path: 'assets/' + asset.object_key, sizeBytes: Number(asset.size_bytes), sha256: asset.sha256 };
      await writeNew(resolve(staging, file.path), bytes); await checkedBytes(resolve(staging, file.path), file); files.push(file);
    }
    await client.query('COMMIT');
    result.stage = 'seal';
    const manifest = { schemaVersion: 1, backupId, createdAt: new Date().toISOString(), database: decodeURIComponent(url.pathname.slice(1)), postgresMajor,
      snapshotConsistent: true, retentionDays: config.retentionDays, files, databaseState };
    const bytes = Buffer.from(JSON.stringify(manifest, null, 2)), manifestSha256 = sha256(bytes);
    await writeNew(resolve(staging, 'manifest.json'), bytes);
    await writeNew(resolve(staging, 'COMPLETE.json'), JSON.stringify({ backupId, manifestSha256 }));
    await verifyBackup(staging, manifestSha256); await rename(staging, target); await verifyBackup(target, manifestSha256);
    Object.assign(result, { localVerified: true, manifestSha256, directory: target, tables: databaseState.tables.length, assets: assets.length });
    result.stage = 'external';
    result.external = config.externalRoot ? await replicate(config, target, manifestSha256) : { verified: false, reason: 'not_configured' };
    result.passed = true; result.stage = 'complete';
    return result;
  } catch (error) {
    result.errorCode = error instanceof BackupError ? error.code : ['28P01', '28000'].includes(error.code) ? 'BACKUP_AUTHENTICATION' : error.code === '42501' ? 'BACKUP_DB_PERMISSION' : ['ECONNREFUSED', 'ETIMEDOUT', 'EACCES', 'EPERM', 'ENOSPC', 'ENOENT', 'EEXIST', 'ENOTDIR'].includes(error.code) ? error.code : 'BACKUP_FAILED';
    throw Object.assign(new BackupError(result.errorCode), { result });
  } finally {
    if (client) { await client.query('ROLLBACK').catch(() => {}); await client.query("SELECT pg_advisory_unlock(hashtextextended('feedback-hub-backup',0))").catch(() => {}); client.release(); }
    await pool?.end();
    await writeNew(resolve(config.localRoot, backupId + '.result.json'), JSON.stringify(result, null, 2));
  }
}

export async function restoreBackup(config, root, expectedManifestSha256) {
  const manifest = await verifyBackup(root, expectedManifestSha256), commands = [], runId = id();
  const targetName = 'feedback_backup_restore_' + randomUUID().replaceAll('-', '').slice(0, 16);
  const restoreRoot = resolve(workspace, '.local/backup-restores', runId), assetsRoot = resolve(restoreRoot, 'assets');
  const result = { passed: false, targetDatabase: targetName, restoreDirectory: restoreRoot, commands, existingDataOverwritten: false, secretsPrinted: false };
  let control, restored, client;
  await directory(restoreRoot, true);
  try {
    const url = sourceUrl(config);
    requireValue(targetName !== decodeURIComponent(url.pathname.slice(1)), 'BACKUP_RESTORE_TARGET_INVALID');
    await native(config, 'pg_restore', ['--list', resolve(root, 'database.dump')], decodeURIComponent(url.pathname.slice(1)), commands);
    control = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 });
    control.on('error', () => {});
    requireValue(!(await control.query('SELECT 1 FROM pg_database WHERE datname=$1', [targetName])).rowCount, 'BACKUP_RESTORE_TARGET_EXISTS');
    await control.query(`CREATE DATABASE ${quote(targetName)} TEMPLATE template0`);
    await native(config, 'pg_restore', ['--exit-on-error', '--no-owner', '--no-acl', '--dbname=' + targetName, resolve(root, 'database.dump')], targetName, commands);
    await directory(assetsRoot, true);
    for (const file of manifest.files) if (file.path.startsWith('assets/')) await copyChecked(resolve(root, file.path), resolve(restoreRoot, file.path), file);
    url.pathname = '/' + targetName;
    restored = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 }); client = await restored.connect();
    restored.on('error', () => {}); client.on('error', () => {});
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const actual = await inspectDatabase(client);
    requireValue(JSON.stringify(actual) === JSON.stringify(manifest.databaseState), 'BACKUP_RESTORE_DATA_MISMATCH');
    const assets = (await client.query('SELECT object_key,size_bytes,sha256 FROM feedback_assets ORDER BY id')).rows;
    requireValue(assets.length === manifest.files.length - 1, 'BACKUP_RESTORE_ASSET_MISMATCH');
    for (const asset of assets) await readStoredAsset(assetsRoot, asset);
    await client.query('COMMIT');
    Object.assign(result, { passed: true, tables: actual.tables.length, assets: assets.length, dataEqual: true, schemaEqual: true });
    return result;
  } catch (error) { result.errorCode = error instanceof BackupError ? error.code : 'BACKUP_RESTORE_FAILED'; throw Object.assign(new BackupError(result.errorCode), { result }); }
  finally {
    if (client) { await client.query('ROLLBACK').catch(() => {}); client.release(); }
    await restored?.end(); await control?.end();
    await writeNew(resolve(restoreRoot, 'result.json'), JSON.stringify(result, null, 2));
  }
}

export async function backupPlan(config) {
  let externalVerified = false;
  if (config.externalRoot) {
    const entries = await readdir(config.localRoot).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    for (const name of entries.filter(name => name.endsWith('.result.json'))) {
      const record = JSON.parse(await readFile(resolve(config.localRoot, name)));
      if (record.passed && record.external?.verified && record.external.destinationFingerprint === sha256(Buffer.from(config.externalRoot))) {
        await verifyBackup(resolve(config.externalRoot, record.backupId), record.manifestSha256); externalVerified = true;
      }
    }
  }
  return { frequency: config.frequency, time: config.time, timeZone: config.timeZone, retentionDays: config.retentionDays,
    externalConfigured: Boolean(config.externalRoot), externalVerified, scheduleEnabled: config.scheduleEnabled,
    readyForSchedulerRegistration: config.scheduleEnabled && externalVerified, schedulerRegistered: false, automaticDeletion: false };
}

export async function main(args = process.argv.slice(2), env) {
  try {
    env ??= { ...parse(await readFile(resolve(workspace, '.env'))), ...process.env };
    const config = readBackupConfig(env), [command, root, expectedHash] = args;
    let result;
    if (command === 'create') {
      requireValue(args.length <= 2 && (!root || root === '--scheduled'), 'BACKUP_ARGUMENTS_INVALID');
      if (root === '--scheduled') requireValue((await backupPlan(config)).readyForSchedulerRegistration, 'BACKUP_SCHEDULE_NOT_READY');
      result = await createBackup(config, event => console.log(JSON.stringify(event)));
    } else if (command === 'verify') {
      requireValue(args.length === 3, 'BACKUP_ARGUMENTS_INVALID');
      const manifest = await verifyBackup(resolve(root), expectedHash);
      result = { passed: true, backupId: manifest.backupId, filesVerified: manifest.files.length };
    } else if (command === 'restore') {
      requireValue(args.length === 3, 'BACKUP_ARGUMENTS_INVALID'); result = await restoreBackup(config, resolve(root), expectedHash);
    } else if (command === 'plan') { requireValue(args.length === 1, 'BACKUP_ARGUMENTS_INVALID'); result = await backupPlan(config); }
    else throw new BackupError('BACKUP_COMMAND_INVALID');
    console.log(JSON.stringify(result)); return 0;
  } catch (error) {
    console.error(JSON.stringify({ passed: false, errorCode: error instanceof BackupError ? error.code : ['ECONNREFUSED', 'ETIMEDOUT', 'EACCES', 'EPERM', 'ENOSPC', 'ENOENT', 'EEXIST', 'ENOTDIR'].includes(error.code) ? error.code : 'BACKUP_FAILED', ...(error.result ? { backupId: error.result.backupId, stage: error.result.stage } : {}), secretsPrinted: false }));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
