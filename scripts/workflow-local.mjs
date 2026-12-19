import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createServer, createConnection } from 'node:net';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { pinned, integritySteps } from './workflow-hub.mjs';

const root = resolve('.local/workflow/temp');
const host = '127.0.0.1';
const fail = code => { throw Object.assign(new Error(code), {code}); };

function checked(path) {
  if (lstatSync(path).isSymbolicLink() || realpathSync(path) !== resolve(path)) fail('UNSAFE_DIRECTORY');
}

export function tempRoot() {
  for (const path of ['.local','.local/workflow',root]) {
    if (!existsSync(path)) mkdirSync(path);
    checked(path);
  }
}

function remove(id) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) fail('INVALID_TEMP_ID');
  const path = join(root,id);
  checked(path);
  const marker = join(path,'.finished');
  checked(marker);
  if (readFileSync(marker,'utf8') !== id || existsSync(join(path,'data/postmaster.pid'))) fail('ACTIVE_OR_UNKNOWN');
  rmSync(path,{recursive:true,maxRetries:3});
}

export function clean(args) {
  tempRoot();
  const ids = readdirSync(root).filter(x => existsSync(join(root,x,'.finished')));
  if (args.length) remove(args[0]);
  console.log(args.length ? '정리 완료 ' + args[0] : '정리 가능 ' + ids.length + ' ' + ids.join(' '));
  return 0;
}

async function freePort() {
  const listener = createServer().listen(0,host);
  await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(done => listener.close(done));
  return port;
}

async function probe(kind,port) {
  const api = kind === 'API';
  const response = await fetch('http://' + host + ':' + port + (api ? '/api/health' : '/'), {redirect:'error',signal:AbortSignal.timeout(2500)});
  if (!response.ok) fail('HTTP_' + response.status);
  if (api) {
    const body = await response.json();
    if (body.status !== 'ok' || body.stage !== 'feedback-core') fail('API_RESPONSE');
  } else if (!(await response.text()).includes('<title>Feedback Hub — Admin</title>')) fail('ADMIN_RESPONSE');
  return {exitCode:0};
}

export function checks() {
  return [['API',4000],['Admin',5174]].map(([id,port]) => ({id,independent:true,run:()=>probe(id,port)}));
}

export async function databasePort() {
  const config = existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {};
  const url = new URL(process.env.DATABASE_URL ?? config.DATABASE_URL);
  if (!['postgresql:','postgres:'].includes(url.protocol) || ![host,'localhost','[::1]'].includes(url.hostname)) fail('LOCAL_DB_REQUIRED');
  const socket = createConnection({host:url.hostname === '[::1]' ? '::1' : host,port:Number(url.port || 5432)});
  socket.setTimeout(2000,()=>socket.destroy(Object.assign(new Error(),{code:'ETIMEDOUT'})));
  try { await once(socket,'connect'); return {exitCode:0}; }
  finally { socket.destroy(); }
}

export function chromeVersion() {
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "(Get-Item -LiteralPath 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe').VersionInfo.ProductVersion"],{encoding:'utf8',windowsHide:true,timeout:10000});
  const version = result.stdout?.trim();
  if (!/^\d+(\.\d+){3}$/.test(version)) fail('CHROME_VERSION_UNKNOWN');
  console.log('Chrome ' + version);
  return {exitCode:0,version};
}

function execute(code,command,args,env,cwd) {
  const result = spawnSync(command,args,{env,cwd,windowsHide:true,timeout:120000,stdio:'ignore'});
  if (result.status !== 0) fail(result.error?.code ?? code);
}

async function waitReady(child,check) {
  let error;
  child.on('error',e => {error = e;});
  for (let n=0;n<100;n++) {
    if (error || child.exitCode !== null || child.signalCode) fail(error?.code ?? 'START_FAILED');
    try { await check(); return; } catch { await delay(150); }
  }
  fail('NOT_READY');
}

function verifyTools(directory,files) {
  const expected = new Map(files.map(file=>[file.path.slice('pgsql/'.length),file]));
  function visit(folder,prefix) {
    checked(folder);
    for (const entry of readdirSync(folder,{withFileTypes:true})) {
      const path = join(folder,entry.name);
      const key = prefix + entry.name;
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        visit(path,key+'/');
        continue;
      }
      const file = expected.get(key);
      if (!file || !entry.isFile() || entry.isSymbolicLink()) fail('PG_CACHE_UNEXPECTED');
      pinned(path,file.sha256,file.size);
      expected.delete(key);
    }
  }
  visit(directory,'');
  if (expected.size) fail('PG_CACHE_INCOMPLETE');
}

function prepareTools(path,env) {
  const manifest = JSON.parse(pinned('docs/results/26-project-integration-resources.json','d971fa97c626cba49698fbfa605f2b5d262072d43a6cd271de4bcd1286bf8021'));
  const archive = manifest.provenance.postgresql;
  const files = manifest.postgres_extracted_files;
  const directory = resolve('.local/workflow','pgsql-'+archive.sha256);
  const cacheHit = Boolean(lstatSync(directory,{throwIfNoEntry:false}));
  const started = performance.now();
  if (!cacheHit) {
    unpack(path,env,archive,files);
    const staged = join(path,'pgsql');
    verifyTools(staged,files);
    try { renameSync(staged,directory); }
    catch (error) {
      if (!existsSync(directory)) throw error;
      verifyTools(directory,files);
    }
  } else verifyTools(directory,files);
  const metrics = {cacheHit,checkedFiles:files.length,extractedBytes:cacheHit ? 0 : files.reduce((sum,f)=>sum+f.size,0),
    preparationMs:Math.round(performance.now()-started)};
  return {directory,metrics};
}

function unpack(path,env,archive,files) {
  const zip = resolve('.local/verification-resources',archive.filename);
  pinned(zip,archive.sha256,archive.size_bytes);
  writeFileSync(join(path,'tools.txt'),files.map(f=>f.path).join('\n'),{flag:'wx'});
  const command = `
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $z=[IO.Compression.ZipFile]::OpenRead($env:HUB_ZIP)
    try {
      foreach($name in (Get-Content -LiteralPath tools.txt -Encoding UTF8)){
        $out=Join-Path $PWD $name
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($out))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($name),$out)
      }
    } finally { $z.Dispose() }`;
  execute('UNPACK_FAILED','powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{...env,HUB_ZIP:zip},path);
}

export function localSteps(start) {
  return [...integritySteps(true), {id:'격리 PostgreSQL 및 실행 권한' + (start ? ' · API · Admin' : ''),run:()=>isolated(start)}];
}

async function isolated(start) {
  tempRoot();
  const id = randomUUID();
  const path = join(root,id);
  mkdirSync(path);
  const data = join(path,'data');
  let tools;
  const bin = name => join(tools.directory,'bin',name + '.exe');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|systemroot|windir|temp|tmp|comspec|pathext|userprofile|appdata|localappdata|programdata)$/i.test(key)));
  const options = {windowsHide:true,stdio:'ignore',cwd:path,env};
  const children = [];
  let server;
  let phase = 'POSTGRES_HASH';
  try {
    tools = prepareTools(path,env);
    const port = await freePort();
    const owner = randomBytes(32).toString('hex'), password = randomBytes(32).toString('hex');
    const pw = join(path,'init.pw');
    writeFileSync(pw,owner + '\n',{flag:'wx',mode:0o600});
    phase = 'INITDB';
    try { execute(phase,bin('initdb'),['-D',data,'-U','integration_owner','--auth=scram-sha-256','--locale=C','-E','UTF8','--pwfile='+pw],env,path); }
    finally { rmSync(pw); }
    phase = 'POSTGRES_START';
    const db = '@' + host + ':' + port + '/postgres';
    const ownerUrl = 'postgresql://integration_owner:' + owner + db;
    const {default:pg} = await import('pg');
    server = spawn(bin('postgres'),['-D',data,'-h',host,'-p',String(port),'-c','log_statement=none','-c','log_min_error_statement=panic'],options);
    await waitReady(server,async ()=>{
      const probe = new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000,query_timeout:1000});
      try {
        await probe.connect();
        await probe.query('SELECT 1');
      } finally { await probe.end(); }
    });
    const runtimeUrl = 'postgresql://feedback_hub_app:' + password + db;
    const runtime = {...env,NODE_ENV:'test',DATABASE_URL:runtimeUrl,PRIVATE_STORAGE_DIR:'.local/test',
      RATE_LIMIT_IP_WINDOW_SECONDS:'10',RATE_LIMIT_USER_WINDOW_SECONDS:'10',RATE_LIMIT_IP_MAX:'5',
      RATE_LIMIT_USER_MAX:'3',PROJECT_STORAGE_LIMIT_BYTES:'1048576'};
    const api = join(path,'apps/api');
    const tsx = ['--import','tsx'];
    const migrate = () => execute('MIGRATION',process.execPath,[...tsx,'apps/api/scripts/migrate.ts'],{...runtime,MAINTENANCE_DATABASE_URL:ownerUrl},path);
    phase = 'PREPARE';
    for (const item of ['scripts','src','package.json','tsconfig.json']) cpSync('apps/api/'+item,join(api,item),{recursive:true});
    for (const item of ['package.json','tsconfig.base.json']) cpSync(item,join(path,item));
    cpSync('apps/api/sql',join(api,'sql'),{recursive:true,filter:src=>Number(/^([0-9]+)/.exec(src.split(/[\\/]/).pop())?.[1] ?? 0) < 5});
    migrate();
    phase = 'ROLES';
    const client = new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:3000});
    await client.connect();
    try {
      await client.query(readFileSync('docs/security/database-role-review.sql','utf8'));
      await client.query("ALTER ROLE feedback_hub_app PASSWORD '" + password + "'");
    } finally { await client.end(); }
    cpSync('apps/api/sql',join(api,'sql'),{recursive:true});
    migrate();
    execute('DB_ROLE',process.execPath,[...tsx,'apps/api/scripts/check-db.ts'],runtime,path);
    if (start) {
      for (const kind of ['API','Admin']) {
        phase = kind + '_START';
        const servicePort = await freePort();
        const isApi = kind === 'API';
        if (!isApi) cpSync('apps/admin/dist',join(path,'dist'),{recursive:true});
        const args = isApi ? [...tsx,'apps/api/src/index.ts'] : [resolve('node_modules/vite/bin/vite.js'),'preview','--host',host,'--port',String(servicePort),'--strictPort'];
        const child = spawn(process.execPath,args,{...options,env:isApi ? {...runtime,API_PORT:String(servicePort)} : env});
        children.push(child);
        await waitReady(child,()=>probe(kind,servicePort));
      }
    }
    return {exitCode:0,...tools.metrics, migrations:readdirSync(join(api,'sql')).filter(x=>x.endsWith('.sql')),services:start};
  } catch (error) {
    return {exitCode:1,reason:phase.toUpperCase(),code:error.code};
  } finally {
    for (const child of children.reverse()) {
      if (child.pid && child.exitCode === null && !child.signalCode) {
        const done = once(child,'exit');
        child.kill();
        await done;
      }
    }
    if (server?.pid && server.exitCode === null && !server.signalCode) {
      execute('PG_STOP',bin('pg_ctl'),['stop','-D',data,'-m','fast','-w'],env,path);
    }
    if (!existsSync(join(data,'postmaster.pid'))) {
      writeFileSync(join(path,'.finished'),id,{flag:'wx'});
      remove(id);
    } else fail('PG_STOP');
  }
}
