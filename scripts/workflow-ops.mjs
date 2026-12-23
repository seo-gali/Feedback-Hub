import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { parseEnv } from 'node:util';
import { main } from './workflow.mjs';
import { clean, tempRoot, checks } from './workflow-local.mjs';
import { pinned, digest } from './workflow-hub.mjs';
import { dockerConnection } from './docker-connection.mjs';
import { gitTask, gitStatus } from './workflow-git.mjs';

const [mode,...args] = process.argv.slice(2);
const requireOk = (ok,code) => { if (!ok) throw new Error(code); };
const read = path => readFileSync(path,'utf8');
const failCode = error => /^[A-Z0-9_]+$/.test(error.code ?? error.message) ? error.code ?? error.message : 'CHECK_FAILED';
const root = '.local/workflow/temp';

function settings() {
  const file = parseEnv(read('.env'));
  const name = process.env.OPERATIONAL_TEST_DATABASE ?? file.OPERATIONAL_TEST_DATABASE;
  requireOk(/^feedback_restore_[a-f0-9]+_2$/.test(name) && name.length <= 63, 'OPERATIONAL_TEST_DATABASE_REQUIRED');
  requireOk(![file.NODE_ENV,process.env.NODE_ENV].includes('production'), 'LOCAL_ONLY');
  const [runtime,owner] = ['DATABASE_URL','MAINTENANCE_DATABASE_URL'].map(key => {
    requireOk(!process.env[key] || process.env[key] === file[key], 'DB_OVERRIDE');
    const url = new URL(file[key]);
    requireOk(['postgres:', 'postgresql:'].includes(url.protocol) && url.host === '127.0.0.1:55433' &&
      !url.search && !url.hash && /^\/[a-zA-Z0-9_]+$/.test(url.pathname) && url.pathname !== '/' + name, 'DB_TARGET');
    return url;
  });
  requireOk(runtime.pathname === owner.pathname && runtime.username === 'feedback_hub_app' && owner.username !== runtime.username, 'DB_ROLE');
  runtime.pathname = owner.pathname = '/' + name;
  return {name,runtime,owner};
}

async function connection(config) {
  const {default:pg} = await import('pg');
  const client = new pg.Client({connectionString:config.owner.href,connectionTimeoutMillis:5000,statement_timeout:10000});
  await client.connect();
  try {
    const result = await client.query("SELECT current_database() db, current_setting('server_version_num')::int version, EXISTS(SELECT FROM public.schema_migrations WHERE name='006_project_members.sql') ready");
    const {db,version,ready} = result.rows[0];
    requireOk(db === config.name && ready && version >= 180000 && version < 190000, 'RESTORE_NOT_READY');
    return client;
  } catch (e) { await client.end(); throw e; }
}

async function preflight() {
  requireOk(await main(['integrity']) === 0, 'INTEGRITY');
  gitStatus();
  const config = settings();
  const tools = JSON.parse(pinned('docs/results/29-pg-container-tools.json','bacfdfd49df064bffcfefb53e70add2670d8adc659d91801d47119248aaa2f3a'));
  const {cli,host} = await dockerConnection(tools,process.env,async path=>{
    const bytes=readFileSync(path);
    return {sizeBytes:bytes.length,sha256:digest(bytes)};
  },requireOk);
  const target = 'feedback-hub18-postgres-1';
  const query = spawnSync(cli,[...host,'inspect','--format','{{.State.Health.Status}} {{.Image}}',target],
    {encoding:'utf8',windowsHide:true,timeout:30000});
  requireOk(query.status === 0 && query.stdout.trim() === 'healthy ' + tools.containers[target].image, 'DOCKER_HEALTH');
  const client = await connection(config);
  await client.end();
  console.log('Node',process.version,'· Docker · Chrome · PostgreSQL 18 · Git 확인 완료');
}

const tables = 'projects,project_integrations,project_members,local_credentials,users,user_identities,admin_sessions,feedback,feedback_snapshots,feedback_assets,feedback_comments,feedback_mentions,feedback_events,notifications,feedback_evidence,development_sessions';
const group = 'feedback_hub_runtime';
async function checkEmpty(client) {
  const result = await client.query(`SELECT 1 FROM (
    SELECT datacl acl FROM pg_database WHERE datname=current_database()
    UNION ALL SELECT nspacl FROM pg_namespace WHERE nspname='public'
    UNION ALL SELECT relacl FROM pg_class WHERE relnamespace='public'::regnamespace
    UNION ALL SELECT attacl FROM pg_attribute JOIN pg_class ON attrelid=pg_class.oid WHERE relnamespace='public'::regnamespace
    UNION ALL SELECT proacl FROM pg_proc WHERE oid IN ('public.register_project(uuid,text,jsonb)'::regprocedure,'public.add_project_member(uuid,uuid,text,text,text)'::regprocedure)
    ) a, LATERAL aclexplode(a.acl) x WHERE x.grantee=$1::regrole LIMIT 1`,[group]);
  requireOk(!result.rowCount,'EXISTING_TEST_GRANTS');
}

async function permissions(client,name,enable) {
  const grants = `GRANT USAGE ON SCHEMA public TO feedback_hub_runtime;
    GRANT SELECT ON projects,project_integrations,project_members,local_credentials TO feedback_hub_runtime;
    GRANT SELECT,INSERT,UPDATE ON users,user_identities,admin_sessions,feedback,feedback_snapshots,feedback_assets,
      feedback_comments,feedback_mentions,feedback_events,notifications,feedback_evidence TO feedback_hub_runtime;
    GRANT EXECUTE ON FUNCTION register_project(UUID,TEXT,JSONB),add_project_member(UUID,UUID,TEXT,TEXT,TEXT) TO feedback_hub_runtime;
    GRANT UPDATE (name,description,project_type,technology_stack,repository_url,workspaces,ai_tools,profile_version) ON projects TO feedback_hub_runtime;
    GRANT SELECT,INSERT ON development_sessions TO feedback_hub_runtime;
    GRANT UPDATE (model,working_directory,activity_at) ON development_sessions TO feedback_hub_runtime;`;
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL search_path = public, pg_catalog');
    if (enable) {
      await checkEmpty(client);
      await client.query('GRANT CONNECT ON DATABASE '+name+' TO '+group+'; '+grants);
    } else {
      await client.query('REVOKE ALL ON '+tables+' FROM '+group+'; REVOKE EXECUTE ON FUNCTION register_project(UUID,TEXT,JSONB),add_project_member(UUID,UUID,TEXT,TEXT,TEXT) FROM '+group+
        '; REVOKE USAGE ON SCHEMA public FROM '+group+'; REVOKE CONNECT ON DATABASE '+name+' FROM '+group);
      await checkEmpty(client);
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; }
}

async function startAdmin() {
  const server = spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','apps/admin','--host','127.0.0.1','--port','5174','--strictPort'],
    {stdio:['ignore','pipe','ignore'],windowsHide:true});
  try {
    await new Promise((done,fail)=>{
      const timer = setTimeout(()=>fail(new Error('ADMIN_TIMEOUT')),20000);
      server.once('error',fail);
      server.once('exit',()=>{clearTimeout(timer);fail(new Error('ADMIN_PORT_OR_START'));});
      server.stdout.on('data',data=>{if(data.toString().includes('5174')) {clearTimeout(timer);done();}});
    });
    await checks()[1].run();
    return server;
  } catch (e) { server.kill(); throw e; }
}

async function full() {
  const config = settings();
  const id = randomUUID(), path = root+'/'+id;
  tempRoot();
  mkdirSync(path);
  Object.assign(process.env,{OPERATIONAL_TEST_DATABASE:config.name,DB_PERMISSION_TEST_DATABASE:config.name,
    DATABASE_URL:config.runtime.href,MAINTENANCE_DATABASE_URL:config.owner.href,HUB_TEST_TEMP:path});
  let client,server,granted=false,stopped=false;
  const stop = () => { stopped=true; };
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  const record = {id,started:new Date().toISOString(),verified:false,permissions:false};
  try {
    const status = await main(['verify'],async step=>{
      requireOk(!stopped,'INTERRUPTED');
      if (step === 'DB 실행 권한 확인') {
        client = await connection(config);
        const lock = await client.query("SELECT pg_try_advisory_lock(hashtext('hub-verification')) AS acquired");
        requireOk(lock.rows[0].acquired,'DB_BUSY');
        await permissions(client,config.name,true);
        granted=true;
      }
      if (step === 'test:workflow-cli') server = await startAdmin();
    });
    record.verified = status === 0;
    if (status) {
      await main(['diagnose','--verify']);
      throw new Error('VERIFY_FAILED');
    }
    requireOk(granted && server?.exitCode === null && !stopped,'NOT_READY');
    const permission = spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','tests/database-permissions.test.ts'],
      {windowsHide:true,timeout:120000,encoding:'utf8'});
    requireOk(permission.status === 0 && /pass [1-9]/.test(permission.stdout) && /skipped 0/.test(permission.stdout),'PERMISSION_TEST');
    record.permissions=true;
    console.log('DB 권한 검사 통과');
  } finally {
    try {
      if (granted) {
        await permissions(client,config.name,false);
        record.revoked = true;
        console.log('임시 권한 회수 확인');
      }
    } finally {
      if (server && server.exitCode === null && server.signalCode === null) {
        const exited = once(server,'exit');
        server.kill();
        await exited;
      }
      await client?.end();
      writeFileSync(join(path,'.finished'),id,{flag:'wx'});
      writeFileSync('.local/workflow/session-'+id+'.json',JSON.stringify(record,null,2),{flag:'wx'});
      console.log('세션 정리 명령 · pnpm clean:session '+id);
      await main(['report','--verify']);
    }
  }
}

function cleanSession(id) {
  tempRoot();
  if (!id) {
    for (const name of readdirSync(root)) {
      if (existsSync('.local/workflow/session-'+name+'.json')) console.log('pnpm clean:session '+name);
    }
    return;
  }
  requireOk(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id),'SESSION_ID');
  const manifest = '.local/workflow/session-'+id+'.json';
  requireOk(lstatSync(manifest).isFile() && JSON.parse(read(manifest)).id===id,'SESSION_RECORD');
  const path = join(root,id);
  requireOk(!lstatSync(path).isSymbolicLink(),'SESSION_LINK');
  function checkFolder(folder) {
    for (const entry of readdirSync(folder,{withFileTypes:true})) {
      requireOk(!entry.isSymbolicLink(),'SESSION_LINK');
      if (folder === path) requireOk(entry.name === '.finished' ||
        /^(backup-unit|backup-cli-test|storage-test|zip-check|hash-verifier-test|comment-parser)-[a-zA-Z0-9_-]+$/.test(entry.name),'UNKNOWN_FILE');
      if (entry.isDirectory()) checkFolder(join(folder,entry.name));
    }
  }
  checkFolder(path);
  clean([id]);
}

try {
  pinned(process.execPath,'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e',100523336);
  if (mode === 'preflight' && !args.length) await preflight();
  else if (mode === 'verify:full' && !args.length) await full();
  else if (mode === 'clean:session' && args.length <= 1) cleanSession(args[0]);
  else if (mode === 'git:check' || mode === 'git:publish') gitTask(mode,args);
  else throw new Error('INVALID_ARGUMENTS');
} catch (error) {
  console.error('실행 중단',failCode(error));
  process.exitCode=1;
}
