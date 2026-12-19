import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, openSync, closeSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifacts, hubSteps, json, integritySteps } from './workflow-hub.mjs';
import { checks, clean, localSteps, databasePort, chromeVersion } from './workflow-local.mjs';
import { plan, review } from './workflow-review.mjs';
import { boileropsSteps, smokeSteps } from './workflow-targets.mjs';

function child(step) {
  step.before?.();
  const args = typeof step.command === 'function' ? step.command() : step.command;
  const result = spawnSync(args[0], args.slice(1), { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const skipped = /(?:^|\n)[ℹ#] skipped (\d+)/.exec(output)?.[1];
  const reason = result.error?.code ?? result.signal ?? (
    /dubious ownership/.test(output) ? 'GIT_OWNERSHIP' :
    /PSSecurityException|UnauthorizedAccess|running scripts is disabled/i.test(output) ? 'SCRIPT_ACCESS_DENIED' :
    /OPERATIONAL_TEST_DATABASE/.test(output) ? 'TEST_DATABASE_REQUIRED' :
    /EACCES|EPERM/.test(output) ? 'FILE_ACCESS_DENIED' :
    /ERR_ASSERTION/.test(output) ? 'ASSERTION_FAILED' :
    /error TS\d+/.test(output) ? 'TYPE_CHECK_FAILED' :
    /ECONNREFUSED/.test(output) ? 'ECONNREFUSED' : undefined);
  const testsSkipped = Number(skipped ?? 0);
  const exitCode = result.status || (result.status === null || testsSkipped ? 1 : 0);
  return { command: args, processExitCode: result.status, exitCode, reason: reason ?? (testsSkipped ? 'TESTS_SKIPPED' : undefined),
    ...(skipped ? { testsSkipped } : {}), ...(exitCode === 0 ? step.result?.(result.stdout) : {}) };
}

async function run(mode, makeSteps, meta = {}, beforeStep) {
  const startedAt = new Date().toISOString();
  let steps;
  try { steps = makeSteps(); }
  catch (error) { steps = [{ id: '입력 확인', run: () => { throw error; } }]; }
  let exitCode = 0;
  const results = [];
  for (const step of steps) {
    const start = performance.now();
    if ((typeof step.skip === 'function' ? step.skip() : step.skip) || (exitCode && !step.independent)) {
      results.push({ id: step.id, status: 'skipped', exitCode: null, durationMs: 0,
        ...(Array.isArray(step.command) ? { command: step.command } : {}) });
      continue;
    }
    let detail;
    try { await beforeStep?.(step.id); detail = step.command ? child(step) : await step.run(); }
    catch (error) { detail = { exitCode: 1, reason: error.code ?? error.cause?.code ?? (/OPERATIONAL_TEST_DATABASE/.test(error.message) ? 'TEST_DATABASE_REQUIRED' : 'CHECK_FAILED') }; }
    if (detail.exitCode !== 0) exitCode ||= detail.exitCode;
    const outcome = detail.exitCode === 0 ? 'passed' : 'failed';
    results.push({ id: step.id, status: outcome, durationMs: Math.round(performance.now() - start), ...detail });
    if (detail.exitCode) {
      if (meta.failures) meta.failures[step.id] = (meta.failures[step.id] ?? 0) + 1;
      console.log(step.id, '실패', detail.reason ?? detail.issues?.[0]?.reason ?? detail.exitCode);
    }
  }
  const directory = '.local/workflow';
  mkdirSync(directory, { recursive: true });
  const report = join(directory, `${mode.replaceAll(':','-')}-${startedAt.replaceAll(':', '-')}-${randomUUID()}.json`);
  writeFileSync(report, JSON.stringify({ mode, ...meta, startedAt, finishedAt: new Date().toISOString(), exitCode, steps: results }, null, 2), { flag: 'wx' });
  const counts = ['passed','failed','skipped'].map(status => results.filter(step => step.status === status).length);
  console.log(`통과 ${counts[0]} · 실패 ${counts[1]} · 미실행 ${counts[2]} · ${report}`);
  return exitCode;
}

function releaseSteps(report) {
  return [{ id: '검증된 배포 후보 해시 재대조', run: () => {
    const previous = json(report);
    const labels = hubSteps().map(step => step.id);
    if (previous.mode !== 'verify' || previous.exitCode !== 0 || previous.steps?.length !== labels.length ||
        !previous.steps.every((step, index) => step.id === labels[index] && step.status === 'passed' && step.exitCode === 0 && !step.testsSkipped)) {
      throw new Error('모든 Hub 검사가 통과한 verify 기록이 필요합니다');
    }
    const current = artifacts();
    if (JSON.stringify(previous.steps.at(-1).artifacts) !== JSON.stringify(current)) throw new Error('검증 이후 배포 후보가 변경됐습니다');
    return { exitCode: 0, artifacts: current, pnpmLockRecorded: current.files.some(file => file.path === 'pnpm-lock.yaml') };
  } }];
}

export async function main([mode, ...args], beforeStep) {
  process.chdir(fileURLToPath(new URL('../', import.meta.url)));
  if (['context','diagnose','report'].includes(mode) && (!args.length || (args.length === 1 && args[0] === (mode === 'context' ? '--start' : '--verify')))) return review(mode,args);
  if (mode === 'clean:temp' && args.length <= 1) return clean(args);
  if (['verify','verify:changed','verify:retry'].includes(mode) && (!args.length || (args.length === 1 && args[0] === '--plan'))) {
    const selected = plan(mode,args);
    return selected ? run(mode, () => selected.steps, selected.meta, beforeStep) : 0;
  }
  if (mode === 'integrity' && !args.length) return run(mode, integritySteps);
  if (mode === 'doctor' && !args.length) return run(mode, () => [
    { id:'Node ' + process.version, run:()=>process.versions.node === '26.15.1' ? {exitCode:0} : {exitCode:1,reason:'NODE_VERSION'} },
    { id:'Chrome 버전', independent:true, run:chromeVersion },
    { id:'로컬 DB 포트', independent:true, run:databasePort },
    ...hubSteps().slice(0,3).map(step=>({...step,independent:true})),
    { id:'API 출력 권한', independent:true, run:()=>{
      if (existsSync('apps/api/dist/index.js')) closeSync(openSync('apps/api/dist/index.js','r+'));
      else return {exitCode:1,reason:'BUILD_REQUIRED'};
      return {exitCode:0};
    } }, ...checks()
  ]);
  if (mode === 'env:test' && !args.length) return run(mode, () => localSteps(false));
  if (mode === 'dev:check' && !args.length) return run(mode,checks);
  if (mode === 'dev:check' && args.length === 1 && args[0] === '--start') return run(mode, () => localSteps(true), {start:true});
  if (mode === 'boilerops' && args.length === 2) return run(mode, () => boileropsSteps(...args));
  if (mode === 'release' && args.length === 1) return run(mode, () => releaseSteps(...args));
  if (mode === 'smoke' && [1, 4, 5].includes(args.length)) return run(mode, () => smokeSteps(...args));
  console.log(`사용법
  node scripts/workflow.mjs context [--start] | doctor | env:test | integrity | dev:check [--start]
  node scripts/workflow.mjs verify:changed [--plan] | verify:retry [--plan] | diagnose [--verify] | report [--verify] | clean:temp [UUID]
  node scripts/workflow.mjs verify
  node scripts/workflow.mjs boilerops <원본 경로> <SDK 파일 경로>
  node scripts/workflow.mjs release <verify 결과 JSON>
  node scripts/workflow.mjs smoke <API 출처> [<Admin 출처> <테스트 프로젝트> <비소속 프로젝트> [<테스트 접수 UUID>]]`);
  return !mode || mode === '--help' ? 0 : 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch (error) {
    console.error('실행 중단', error.code ?? (/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_INPUT'));
    process.exitCode = 2;
  }
}
