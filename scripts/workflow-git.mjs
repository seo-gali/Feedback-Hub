import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { parseEnv } from 'node:util';
import { digest, pinned } from './workflow-hub.mjs';

const executable = 'C:/Program Files/Git/cmd/git.exe';
function requireOk(ok,code) { if (!ok) throw new Error(code); }

function git(...args) {
  const result = spawnSync(executable,args,{windowsHide:true,timeout:90000,maxBuffer:16*1024*1024,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',GIT_NO_REPLACE_OBJECTS:'1'}});
  requireOk(result.status===0,'GIT_'+args[0].replaceAll('-','_').toUpperCase());
  return result.stdout.toString('utf8').trimEnd();
}

export function gitStatus() {
  pinned(executable,'177bc8a9af84fa3a400c694c975fda731d048279c074e1a93947ce8b067ebb48',44872);
  requireOk(!git('rev-parse','--show-prefix'),'GIT_ROOT');
  const branch = git('symbolic-ref','--short','HEAD');
  const remote = git('remote','get-url','--push','--all','origin');
  requireOk(!/[\r\n]/.test(remote) && remote === git('remote','get-url','origin') &&
    (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(remote) || isAbsolute(remote) && !/^[\\/]{2}/.test(remote)), 'REMOTE_TARGET');
  const head = git('rev-parse','HEAD');
  console.log('Git',branch,head.slice(0,12),remote);
  return {branch,remote,head};
}

function inspect(tree,head,message) {
  const env = existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {};
  const secrets = Object.entries(env).filter(([key,value])=>value && /PASSWORD|ADMIN_PW|SECRET|TOKEN|API_KEY|PRIVATE_KEY|DATABASE_URL/i.test(key)).map(([,value])=>value);
  for (const key of ['DATABASE_URL','MAINTENANCE_DATABASE_URL']) {
    if (env[key]) secrets.push(decodeURIComponent(new URL(env[key]).password));
  }
  const forbidden = /(^|\/)(\.env(\..+)?|\.local|\.playwright-mcp|node_modules|backups?\/|id_rsa|id_ed25519)(\/|$)|\.(zip|dump|pem|pfx|key|log|whl|sqlite3?)$/i;
  const token = /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|AKIA|AIza)[A-Za-z0-9_-]{20,}|\beyJ[\w-]{8,}\.eyJ[\w-]{10,}\.[\w-]{12,}|(?:postgres(?:ql)?|https?):\/\/[^/\s:@]+:(?!REPLACE_WITH_)[^@\s/]+@|(?:password|api[_-]?key|secret|token|admin_pw)["']?\s*[:=]\s*["']?(?!REPLACE_WITH_)[a-zA-Z0-9+_./=-]{16,}(?![a-zA-Z0-9+_./=(\-])/i;
  const sensitive = value=>secrets.some(s=>s && value.includes(s)) || token.test(value);
  if (message) requireOk(!sensitive(message),'MESSAGE_SECRET');
  const paths = git('diff','--name-only','--no-renames','-z',head,tree).split('\0').filter(Boolean);
  const entries = new Map(git('ls-tree','-rlz',tree).split('\0').filter(Boolean).map(line=>{
    const tab=line.indexOf('\t');
    return [line.slice(tab+1),line.slice(0,tab).split(/\s+/)];
  }));
  let blocked=0;
  for (const path of paths) {
    let reason='';
    const entry=entries.get(path);
    if (entry) {
      const [mode,type,oid,size] = entry;
      if (forbidden.test(path) && path!=='.env.example') reason='보호 경로';
      else if (type!=='blob' || !/^100(644|755)$/.test(mode)) reason='링크 또는 하위 저장소';
      else if (Number(size)>10*1024*1024) reason='10 MiB 초과';
      else {
        const body=git('cat-file','blob',oid);
        if (sensitive(body)) reason='비밀값 의심';
      }
    }
    if (reason) blocked++;
    console.log(reason || (entry?'변경':'삭제'),JSON.stringify(path));
  }
  requireOk(!blocked,'REVIEW_REQUIRED');
  return paths.length;
}

export function gitTask(mode,args) {
  const publish=mode==='git:publish';
  requireOk(publish ? args.length===3 && args[0]==='--approved' && args[2].trim() : !args.length,'USAGE');
  const state=gitStatus();
  const tree=git('write-tree');
  const count=inspect(tree,state.head,args[2]);
  const approval=digest(JSON.stringify({...state,tree}));
  if (!publish) {
    const pending=git('ls-files','--modified','--others','--exclude-standard','-z').split('\0').filter(Boolean);
    console.log('스테이징',count,'· 검사 제외(미스테이징)',pending.length);
    if (count) console.log('승인 식별자',approval);
    return;
  }
  requireOk(count && approval===args[1],'APPROVAL_MISMATCH');
  const ref='refs/heads/'+state.branch;
  const remoteHead=()=>git('ls-remote','--refs','origin',ref).split('\t')[0];
  requireOk(remoteHead()===state.head,'REMOTE_HEAD_CHANGED');
  requireOk(git('write-tree')===tree,'INDEX_CHANGED');
  git('commit','-m',args[2]);
  const current=gitStatus();
  requireOk(current.branch===state.branch && current.remote===state.remote &&
    git('rev-parse','HEAD^{tree}')===tree && git('show','-s','--format=%P','HEAD')===state.head,'COMMIT_CHANGED');
  git('push','--no-follow-tags','origin',current.head+':'+ref);
  requireOk(remoteHead()===current.head,'REMOTE_HASH');
  console.log('원격 해시 확인',current.head);
}
