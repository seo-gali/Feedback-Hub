import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest, hubSteps, json } from './workflow-hub.mjs';
import { databasePort } from './workflow-local.mjs';

const dir = '.local/workflow';
const baseline = dir + '/baseline.json';
const revision = () => {
  const files = Object.create(null);
  function visit(root) {
    for (const item of readdirSync(root || '.', { withFileTypes: true })) {
      if (['.git', '.local', 'node_modules', 'dist', 'coverage', 'build', 'playwright-report', 'test-results', '.playwright-mcp'].includes(item.name) ||
          /^\.env(?!\.example$)|\.log$|\.tsbuildinfo$/.test(item.name)) continue;
      const path = root ? root + '/' + item.name : item.name;
      if (item.isDirectory()) visit(path);
      else if (item.isFile()) files[path] = digest(readFileSync(path));
      else throw new Error('UNSUPPORTED_PATH');
    }
  }
  visit('');
  return files;
};

function changes(files) {
  if (!existsSync(baseline)) return null;
  const before = json(baseline);
  return [...new Set([...Object.keys(before), ...Object.keys(files)])].filter(path => before[path] !== files[path]);
}

function latest(verifyOnly = false) {
  if (!existsSync(dir)) return;
  const candidates = readdirSync(dir).filter(name => /^(verify|verify-changed|verify-retry|doctor|integrity|env-test|dev-check)-\d{4}-.*\.json$/.test(name) && (!verifyOnly || name.startsWith('verify-')));
  const file = candidates.sort((a,b) => a.slice(a.search(/\d/)).localeCompare(b.slice(b.search(/\d/)))).at(-1);
  if (file) return { ...json(dir + '/' + file), file };
}

function summary(record) {
  if (!record) return '기록 없음';
  const counts = ['passed','failed','skipped'].map(status => record.steps.filter(step => step.status === status).length);
  return record.mode + ' · 통과 ' + counts[0] + ' · 실패 ' + counts[1] + ' · 미실행 ' + counts[2] + ' · 종료 ' + record.exitCode;
}

function problem(step) {
  if (step.issues?.length) return step.issueCount + '건 · ' + step.issues.slice(0,2).map(x => x.file.split(/[\\/]/).pop() + ' ' + x.reason).join(', ');
  if (step.broken?.length) return '링크 확인 ' + step.broken.slice(0,3).join(', ');
  if (/OPERATIONAL_TEST_DATABASE/.test(step.reason)) return '격리 DB 지정 필요';
  return /^[A-Z0-9_]+$/.test(step.reason ?? '') ? step.reason : '단계별 환경·설정 확인 필요';
}

export async function review(mode, args) {
  const record = latest(args[0] === '--verify');
  if (mode === 'context') {
    const files = revision();
    if (args[0] === '--start') {
      mkdirSync(dir, {recursive:true});
      writeFileSync(baseline, JSON.stringify(files));
    }
    const paths = changes(files);
    console.log('Feedback Hub · Node ' + process.version + ' (요구 ' + json('package.json').engines.node + ') · 변경 ' + (paths?.length ?? '기준 없음'));
    if (paths?.length) console.log(paths.slice(0,6).join(', '));
    console.log('DB 포트 ' + await databasePort().then(()=>'연결 가능',e=>e.code ?? '설정 확인') + ' · 최근 검사 ' + summary(record));
    const verify = latest(true);
    if (verify?.file !== record?.file) console.log('최근 검증 ' + summary(verify));
    return 0;
  }
  if (!record) { console.error('대상 기록 없음'); return 2; }
  const failed = record.steps.filter(step => step.status === 'failed');
  console.log(summary(record));
  if (mode === 'diagnose') {
    for (const step of failed) console.log(step.id + ' · ' + problem(step));
    return record.exitCode;
  }
  const path = dir + '/report-' + randomUUID() + '.md';
  const lines = ['# Feedback Hub 검증 결과', '', summary(record), '', '원본 ' + record.file, '', '실행 명령 node scripts/workflow.mjs ' + record.mode + (record.start ? ' --start' : ''),
    '', '검사 시각 ' + record.startedAt, '', '이전 실행 ' + (record.parent ?? '없음'),
    '', '변경 범위 ' + (record.paths?.join(', ') || '미지정'), '', '| 단계 | 결과 | 종료 코드 | 원인 |','|---|---|---|---|'];
  for (const step of record.steps) lines.push('| ' + step.id + ' | ' + ({passed:'통과',failed:'실패',skipped:'미실행'})[step.status] + ' | ' + (step.exitCode ?? '-') + ' | ' + (step.status === 'failed' ? problem(step) : '') + ' |');
  writeFileSync(path, lines.join('\n') + '\n', {flag:'wx'});
  console.log(path);
  return 0;
}

function links(paths) {
  const broken = [];
  for (const path of paths.filter(p => p.endsWith('.md') && existsSync(p))) {
    for (const [,target] of readFileSync(path,'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:#|[a-z]+:|\/\/)/i.test(target)) continue;
      const name = relative('.',resolve(dirname(path),decodeURIComponent(target.split('#')[0])));
      if (isAbsolute(name) || name.startsWith('..') || !existsSync(name)) broken.push(path);
    }
  }
  return { exitCode: Number(!!broken.length), broken, reason: broken.length ? 'BROKEN_LINK' : undefined };
}

function select(paths) {
  const all = hubSteps();
  if (!paths?.length) return all;
  if (paths.every(p => p.endsWith('.md'))) return [
    {id:'문서 링크', run: () => links(paths)},
    ...all.filter(s => ['표기 검사','구조 검사'].includes(s.id)).map(s => ({...s, independent:true}))
  ];
  const tests = new Set(['test:e2e','test:auth','test:feedback']);
  const rules = [
    [/^apps\/admin\/src\/.*\.css$/, ['test:auth:remaining','test:widget','test:interaction']],
    [/^apps\/api\/src\/(auth[^/]*|projects)\.ts$/, ['test:auth:remaining','test:operational','test:widget','test:workflow','test:stress']],
    [/^apps\/api\/src\/(files|asset-storage|handoff)\.ts$/, ['test:files','test:handoff','test:operational','test:comments','test:widget','test:backup','test:stress']]
  ];
  for (const path of paths) {
    const rule = rules.find(([pattern]) => pattern.test(path));
    if (!rule) return all;
    for (const id of rule[1]) tests.add(id);
  }
  return all.filter(s => !s.id.startsWith('test:') || tests.has(s.id));
}

export function plan(mode, args) {
  const files = revision();
  const fingerprint = digest(JSON.stringify(files));
  const paths = changes(files);
  const meta = { fingerprint, paths, failures: {} };
  let steps = mode === 'verify' ? hubSteps() : select(paths);
  const last = latest(true);
  if (last?.fingerprint === fingerprint && last.exitCode) meta.failures = last.failures ?? {};
  if (mode === 'verify:retry') {
    if (!last?.exitCode || !last.fingerprint) throw new Error('NO_RETRY');
    meta.parent = last.file;
    meta.failures = last.failures ?? {};
    if (last.mode === 'verify' || last.full) steps = hubSteps();
    const pending = new Set(last.steps.filter(s => s.status !== 'passed').map(s => s.id));
    if (last.fingerprint === fingerprint && JSON.stringify(last.paths) === JSON.stringify(paths)) {
      steps = steps.filter(s => pending.has(s.id) || /해시|DB 대상|DB 실행|타입·빌드|번들/.test(s.id));
      if (![...pending].every(id => steps.some(s => s.id === id))) throw new Error('PLAN_CHANGED');
    }
  }
  meta.full = mode === 'verify' || steps.length === hubSteps().length || steps.some(s => s.id === 'PowerShell 무결성 검사기 회귀');
  if (args[0] === '--plan') {
    console.log('실행 예정 ' + steps.length + '단계 · ' + steps.map(s => s.id).join(', '));
    return;
  }
  if (steps.some(s => meta.failures[s.id] >= 3)) throw new Error('RETRY_LIMIT');
  return { steps, meta };
}
