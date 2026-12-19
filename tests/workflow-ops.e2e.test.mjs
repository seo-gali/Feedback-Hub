import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pinned } from '../scripts/workflow-hub.mjs';

test('로컬 Git 원격에 승인한 변경만 게시하고 비밀값과 승인 후 변경을 차단', t => {
  const git = 'C:/Program Files/Git/cmd/git.exe';
  pinned(git,'177bc8a9af84fa3a400c694c975fda731d048279c074e1a93947ce8b067ebb48',44872);
  mkdirSync('.local/workflow',{recursive:true});
  const root = mkdtempSync(resolve('.local/workflow/git-e2e-'));
  t.after(()=>rmSync(root,{recursive:true,maxRetries:3}));
  const cwd = join(root,'source'), remote = join(root,'remote.git');
  mkdirSync(cwd);
  function command(bin,args,status=0) {
    const result = spawnSync(bin,args,{cwd,encoding:'utf8',windowsHide:true,env:{
      ...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_ALLOW_PROTOCOL:'file',
      GIT_AUTHOR_NAME:'Test',GIT_COMMITTER_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_EMAIL:'test@example.invalid'
    }});
    assert.equal(result.status,status);
    return result.stdout+result.stderr;
  }
  const run = (...args)=>command(git,args).trim();
  const ops = (status,...args)=>command(process.execPath,[resolve('scripts/workflow-ops.mjs'),...args],status);
  run('init','-q','-b','main');
  run('init','-q','--bare',remote);
  run('remote','add','origin',remote);
  run('commit','--allow-empty','-m','base');
  run('push','origin','main');
  const secret=randomUUID();
  writeFileSync(join(cwd,'.env'),'ADMIN_PW='+secret);
  const stage = text=>{
    writeFileSync(join(cwd,'sample.txt'),text);
    run('add','sample.txt');
  };
  stage(secret);
  const denied=ops(1,'git:check');
  assert.ok(!denied.includes(secret) && denied.includes('REVIEW_REQUIRED'));
  stage('password=' + randomUUID());
  assert.match(ops(1,'git:check'),/REVIEW_REQUIRED/);
  stage('https://user:' + randomUUID() + '@host');
  assert.match(ops(1,'git:check'),/REVIEW_REQUIRED/);
  const review=()=>ops(0,'git:check').match(/[a-f0-9]{64}/)[0];
  const publish=(status,id)=>ops(status,'git:publish','--approved',id,'approved change');
  stage('one');
  const id=review();
  assert.match(ops(1,'git:publish','--approved',id,secret),/MESSAGE_SECRET/);
  stage('two');
  assert.match(publish(1,id),/APPROVAL_MISMATCH/);
  assert.equal(run('rev-list','--count','HEAD'),'1');
  publish(0,review());
  assert.equal(run('rev-parse','HEAD'),run('--git-dir='+remote,'rev-parse','refs/heads/main'));
  assert.equal(run('--git-dir='+remote,'show','main:sample.txt'),'two');
  assert.equal(run('ls-files'),'sample.txt');
});
