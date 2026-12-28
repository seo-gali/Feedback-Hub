import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

export const digest = (bytes, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(bytes).digest(encoding);
export const json = path => JSON.parse(readFileSync(path, 'utf8'));
export const node = (...args) => [process.execPath, ...args];
export const tsx = (...args) => node('node_modules/tsx/dist/cli.mjs', ...args);

function matched(bytes, sha256, size) {
  if (digest(bytes) !== sha256.toLowerCase() || (size !== undefined && bytes.length !== size)) {
    throw new Error('고정 SHA-256 또는 파일 크기 불일치');
  }
  return bytes;
}

export const pinned = (path, sha256, size) => matched(readFileSync(path), sha256, size);

async function resources(name, sha256, packagesOnly = false) {
  const entries = JSON.parse(pinned(`docs/results/${name}`, sha256)).resources.filter(entry => !packagesOnly || entry.path.startsWith('node_modules/'));
  if (!packagesOnly && name === '02-external-resource-hashes.json') {
    throw new Error('이전 도구 목록은 패키지 확인 전용입니다');
  }
  if (!entries?.length) throw new Error('리소스 목록이 비어 있습니다');
  const found = [];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < entries.length) {
      const index = next++, entry = entries[index];
      try { matched(await readFile(entry.path), entry.sha256, entry.size_bytes); }
      catch (error) { found[index] = { file: entry.path, reason: error.code ?? 'HASH_MISMATCH' }; }
    }
  }));
  const issues = found.filter(Boolean);
  return { exitCode: issues.length ? 1 : 0, checked: entries.length, issueCount: issues.length, issues: issues.slice(0, 12) };
}

const loopback = ['127.0.0.1', 'localhost', '[::1]'];

function localDatabase() {
  const env = { ...parseEnv(readFileSync('.env', 'utf8')), ...process.env };
  let urls;
  try { urls = ['DATABASE_URL', 'MAINTENANCE_DATABASE_URL'].map(key => new URL(env[key])); }
  catch { throw new Error('로컬 DB 실행·관리 접속 설정이 필요합니다'); }
  if (!urls.every(url => ['postgres:', 'postgresql:'].includes(url.protocol) && loopback.includes(url.hostname) && !url.search && !url.hash)) {
    throw new Error('검증에는 쿼리 옵션 없는 로컬 DB 주소가 필요합니다');
  }
  if (urls[0].pathname !== urls[1].pathname || urls[0].hostname !== urls[1].hostname || (urls[0].port || '5432') !== (urls[1].port || '5432')) {
    throw new Error('실행·관리 계정의 DB 대상이 일치해야 합니다');
  }
  if (!/^feedback_restore_[a-f0-9]+_2$/.test(process.env.OPERATIONAL_TEST_DATABASE ?? '')) {
    throw new Error('준비된 격리 복원 DB를 OPERATIONAL_TEST_DATABASE로 지정해 주세요');
  }
  return { exitCode: 0 };
}

const packages = ['packages/contracts', 'packages/widget', 'apps/api', 'apps/admin'];
const tsc = (...args) => node('node_modules/typescript/bin/tsc', ...args);
const vite = directory => node('node_modules/vite/bin/vite.js', 'build', directory);
const ps = (...args) => ['powershell.exe', '-NoProfile', '-NonInteractive', '-File', ...args];
const suites = ['test:comment-policy', 'test:environment', 'test:backup', 'test:auth', 'test:auth:remaining', 'test:client-env', 'test:client-secrets', 'test:feedback', 'test:files', 'test:comments', 'test:notifications', 'test:workflow', 'test:handoff', 'test:operational', 'test:widget', 'test:e2e', 'test:interaction', 'test:connect', 'test:stress'];

function testCommand(name) {
  const definition = json('package.json').scripts[name];
  const match = /^(node|tsx) --test (tests\/[\w.-]+(?: tests\/[\w.-]+)*)$/.exec(definition);
  if (!match) throw new Error(`지원하지 않는 검사 명령 정의 ${name}`);
  return (match[1] === 'tsx' ? tsx : node)('--test', ...match[2].split(' '));
}

export function integritySteps(packagesOnly = false) {
  return [
    { id: packagesOnly ? '패키지 해시' : '도구·의존성 해시', run: async () => {
      const fresh = existsSync('node_modules/.modules.yaml');
      if (fresh) pinned('pnpm-lock.yaml', '3eee908f2fda75fdab1370b4bf2c465e8f028f63de12f5a8e1fb10694166f409');
      const result = fresh
        ? await resources('39-pnpm-resources.json', '0f1f95bf93d49fe7f367eecc50494d235aead681574335fd035db5ac8c2fa1f5')
        : await resources('02-external-resource-hashes.json', 'd616f32f268911741c89df42a58667846880691025acef1bb55935cafd09de19', true);
      if (packagesOnly) return result;
      const tools = await resources('29-pg-container-tools.json', 'bacfdfd49df064bffcfefb53e70add2670d8adc659d91801d47119248aaa2f3a');
      pinned(process.execPath, 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e', 100523336);
      pinned('D:/Program Files/DockSlate/libexec/cli-plugins/docker-compose.exe', '0c2d9245a5f61e8e3cc85009b8b4888fa82fded08239d28bd6da5ca818eda2b2', 35110400);
      return {exitCode: result.exitCode || tools.exitCode, checked: result.checked + tools.checked + 2,
        issueCount: result.issueCount + tools.issueCount, issues: [...result.issues, ...tools.issues]};
    } },
    { id: '브라우저 해시', independent: true, run: () => {
      const hash = digest(readFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe'));
      return hash === '7f26a37051ac798bbe82b870f1eb7743634ae79902c635f30235c96451b203d4'
        ? resources('30-browser-pending.json', 'a45811fa332d800df6541b4f92391a7db899728286e1ec9d31c8a34df807cf41')
        : resources('38-browser-159.0.8154.113.json', 'e74fa7dcb52ae0edd7563e1104927adaaf0ee22cb610d5099412aa8dc2f567e4');
    } }
  ].slice(0, packagesOnly ? 1 : 2);
}

export function hubSteps() {
  const testFiles = readdirSync('tests').filter(name => name.endsWith('.ts')).map(name => `tests/${name}`);
  return [
    ...integritySteps(),
    { id: '로컬 DB 대상 검사', independent: true, run: localDatabase },
    { id: 'DB 실행 권한 확인', command: tsx('apps/api/scripts/check-db.ts') },
    { id: '표기 검사', command: node('scripts/check-source-language.mjs') },
    { id: '주석 검사', command: node('scripts/check-comments.mjs') },
    ...packages.flatMap(directory => [
      { id: `${directory} 타입·빌드`, command: tsc('-p', `${directory}/tsconfig.json`) },
      ...(['packages/widget', 'apps/admin'].includes(directory) ? [{ id: `${directory} 번들`, command: vite(directory) }] : [])
    ]),
    { id: '구조 검사', command: node('scripts/verify-scaffold.mjs') },
    { id: '클라이언트 비밀값 검사', command: node('scripts/check-client-secrets.mjs') },
    { id: '테스트 타입', command: tsc('--noEmit', '--strict', '--skipLibCheck', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2024', '--esModuleInterop', ...testFiles) },
    { id: 'test:workflow-cli', command: testCommand('test:workflow-cli') },
    ...suites.map(id => ({ id, command: testCommand(id) })),
    { id: 'PowerShell 무결성 검사기 회귀', command: ps('tests/external-resources.test.ps1') },
    { id: '빌드 산출물 해시', run: () => ({ exitCode: 0, artifacts: artifacts() }) }
  ];
}

export function artifacts() {
  const files = [];
  function visit(path) {
    const entry = lstatSync(path);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      for (const name of readdirSync(path).sort()) visit(`${path}/${name}`);
    } else if (entry.isFile() && !entry.isSymbolicLink()) {
      const bytes = readFileSync(path);
      files.push({ path, sizeBytes: bytes.length, sha256: digest(bytes) });
    } else throw new Error('산출물에 일반 파일 이외의 항목이 있습니다');
  }
  const sdk = 'packages/widget/dist/widget.iife.js';
  const versions = ['.', ...packages].map(directory => {
    const manifest = `${directory}/package.json`;
    visit(manifest);
    const { name, version } = json(manifest);
    return { name, version };
  });
  for (const directory of packages) {
    const count = files.length;
    visit(`${directory}/dist`);
    if (files.length === count) throw new Error('빌드 산출물 디렉터리가 비어 있습니다');
  }
  for (const file of ['apps/api/sql', 'docker-compose.yml', 'docker-compose.pg18.yml', 'docs/results/29-pg-container-tools.json', '.env.example']) visit(file);
  try { visit('pnpm-lock.yaml'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { versions, files, sdkIntegrity: `sha384-${digest(readFileSync(sdk), 'sha384', 'base64')}` };
}
