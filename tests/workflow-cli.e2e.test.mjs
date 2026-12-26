import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';

test('작업 기준 등록부터 링크 실패 진단, 재검증, 보고서와 선택 정리까지', () => {
  mkdirSync('.local/workflow',{recursive:true});
  const cwd = mkdtempSync(resolve('.local/workflow/cli-'));
  function run(expected,...args) {
    const result = spawnSync(process.execPath,['scripts/workflow.mjs',...args],{cwd,encoding:'utf8',windowsHide:true});
    assert.equal(result.status,expected,result.stderr + result.stdout);
    return result.stdout + result.stderr;
  }
  try {
    for (const name of ['scripts','tests','docs','skills','.project','apps','packages','README.md','DESIGN.md','CODEX_TASK.md','AGENTS.md','package.json','pnpm-workspace.yaml','docker-compose.yml','.env.example']) {
      cpSync(name,join(cwd,name),{recursive:true,filter:path=>!/(?:^|[\\/])(?:node_modules|dist|\.local|\.env(?:\.(?!example$).*)?)$/.test(path)});
    }
    run(0,'context','--start');
    const css = join(cwd,'apps/admin/src/cli-test.css');
    writeFileSync(css,'body {}');
    const plan = run(0,'verify:changed','--plan');
    assert.match(plan,/test:e2e/);
    assert.doesNotMatch(plan,/test:handoff/);
    rmSync(css);
    const doc = join(cwd,'docs/cli-test.md');
    writeFileSync(doc,'[링크](missing-cli.md)');
    assert.match(run(1,'verify:changed'),/BROKEN_LINK/);
    assert.match(run(1,'diagnose'),/cli-test.md/);
    assert.match(run(0,'verify:retry','--plan'),/1단계/);
    writeFileSync(doc,'[링크](../AGENTS.md)');
    assert.match(run(0,'verify:retry'),/통과 3/);
    const file = run(0,'report').trim().split('\n').at(-1);
    assert.match(readFileSync(join(cwd,file),'utf8'),/verify:retry/);
    writeFileSync(doc,'[링크](missing-cli.md)');
    run(1,'verify:changed');
    run(1,'verify:retry');
    run(1,'verify:retry');
    assert.match(run(2,'verify:retry'),/RETRY_LIMIT/);
    const id = randomUUID();
    const path = join(cwd,'.local/workflow/temp',id);
    mkdirSync(path,{recursive:true});
    run(2,'clean:temp','../backups');
    run(2,'clean:temp',id);
    writeFileSync(join(path,'.finished'),id);
    assert.match(run(0,'clean:temp'),new RegExp(id));
    run(0,'clean:temp',id);
    assert.ok(!existsSync(path) && existsSync(doc));
  } finally { rmSync(cwd,{recursive:true}); }
});
