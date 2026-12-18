import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { artifacts, hubSteps, json, pinned } from '../../scripts/workflow-hub.mjs';

const root = '.local/workflow';
mkdirSync(root, { recursive: true });
const fixture = mkdtempSync(join(root, 'replay-'));
const calls = [];

async function workflow(args, env = {}) {
  const child = spawn(process.execPath, ['scripts/workflow.mjs', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', data => { text += data; });
  const [exitCode] = await once(child, 'close');
  const path = /검증 기록 (.+\.json)/.exec(text)?.[1];
  assert.ok(path);
  calls.push({ mode: args[0], exitCode, path });
  const report = json(path);
  assert.equal(report.exitCode, exitCode);
  for (const credential of Object.values(env)) assert.ok(!text.includes(credential) && !JSON.stringify(report).includes(credential));
  return report;
}

const gitFiles = JSON.parse(pinned('docs/results/21-verified-git-files.json', '7942c39680ff50a2e53ec8fe9d073ce9d91d60fad7059a52aa3942e621b1b27d')).resources.value;
const patch = JSON.parse(pinned('docs/results/21-patch-manifest.json', '5359250dfda79fc2c3227dc10ea32402bcecc64168b535c07a6f519a1ad6481b'));
const source = '.local/original-apply-21-f89822be6fa1/base';
const originalFiles = patch.changes.filter(change => change.change === 'modified');
for (const file of originalFiles) {
  const path = join(fixture, file.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, pinned(join(source, file.path), file.beforeSha256), { flag: 'wx' });
}
function git(...args) {
  for (const file of gitFiles) pinned(file.Path, file.Sha256, file.Size);
  const result = spawnSync(gitFiles[0].Path, ['-C', fixture, '-c', 'core.autocrlf=false', '-c', 'core.hooksPath=NUL', '-c', 'commit.gpgSign=false', ...args]);
  assert.equal(result.status, 0);
}
git('init', '--quiet');
git('add', '--', ...originalFiles.map(file => file.path));
git('-c', 'user.name=Workflow Replay', '-c', 'user.email=replay@example.invalid', 'commit', '--quiet', '-m', 'Isolated verification fixture');
const sdk = 'packages/widget/dist/widget.iife.js';
assert.equal((await workflow(['boilerops', fixture, sdk])).exitCode, 0);
writeFileSync(join(fixture, originalFiles[0].path), '\n', { flag: 'a' });
const conflict = await workflow(['boilerops', fixture, sdk]);
assert.equal(conflict.exitCode, 1);
assert.deepEqual(conflict.steps.find(step => step.id === '원본 Git 상태').patchConflicts, [originalFiles[0].path]);

const evidence = join(fixture, 'synthetic-verify.json');
const success = { mode: 'verify', exitCode: 0, steps: hubSteps().map(step => ({ id: step.id, status: 'passed', exitCode: 0 })) };
success.steps.at(-1).artifacts = artifacts();
writeFileSync(evidence, JSON.stringify(success));
assert.equal((await workflow(['release', evidence])).exitCode, 0);
success.steps.at(-1).artifacts.files[0].sha256 = '0'.repeat(64);
writeFileSync(evidence, JSON.stringify(success));
assert.equal((await workflow(['release', evidence])).exitCode, 1);

let session = false, bypassDenied = false;
const feedback = new Map();
const credentials = { FEEDBACK_SMOKE_LOGIN_NAME: 'replay-account', FEEDBACK_SMOKE_PASSWORD: 'synthetic-password-never-logged' };
const secretCookie = 'synthetic-session-never-logged';
const app = createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
  if (pathname === '/api/health') return send(200, { status: 'ok' });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  if (pathname === '/api/v1/auth/login') {
    if (data.login_name !== credentials.FEEDBACK_SMOKE_LOGIN_NAME || data.password !== credentials.FEEDBACK_SMOKE_PASSWORD) return send(401, {});
    session = true;
    res.setHeader('Set-Cookie', `feedback_hub_session=${secretCookie}; HttpOnly; Path=/api/v1`);
    return send(200, { data: { csrf_token: 'synthetic-csrf-never-logged' } });
  }
  if (!session || req.headers.cookie !== `feedback_hub_session=${secretCookie}`) return send(401, {});
  if (pathname === '/api/v1/auth/logout') { session = false; return send(200, {}); }
  if (pathname === '/api/v1/feedback' && req.method === 'POST') {
    const existing = feedback.has(data.client_submission_id);
    const record = { ...data, id: data.client_submission_id };
    feedback.set(record.id, record);
    return send(existing ? 200 : 201, { data: record });
  }
  if (pathname === '/api/v1/feedback') return send(searchParams.get('project_key') === 'private' && !bypassDenied ? 403 : 200, { data: [] });
  const record = feedback.get(pathname.split('/').at(-1));
  return send(record ? 200 : 404, { data: record });
});
app.listen(0, '127.0.0.1');
await once(app, 'listening');
try {
  const origin = `http://127.0.0.1:${app.address().port}`;
  const args = ['smoke', origin, origin, 'smoke', 'private'];
  const uuid = 'f4b9cbb3-7c5b-476a-b5d7-87b3fd4d02c7';
  assert.equal((await workflow(['smoke', origin])).exitCode, 0);
  for (const status of [201, 200]) {
    const result = await workflow([...args, uuid], credentials);
    assert.equal(result.exitCode, 0);
    assert.equal(result.steps[4].httpStatus, 403);
    assert.equal(result.steps[5].httpStatus, status);
    assert.equal(result.steps[7].httpStatus, 401);
    assert.ok(!JSON.stringify(result).includes(secretCookie));
  }
  assert.equal(feedback.size, 1);
  bypassDenied = true;
  const rejected = await workflow([...args, uuid], credentials);
  assert.equal(rejected.exitCode, 1);
  assert.equal(rejected.steps[5].status, 'skipped');
  assert.equal(rejected.steps[6].httpStatus, 200);
  assert.equal(rejected.steps[7].httpStatus, 401);
} finally {
  app.close();
}
console.log(JSON.stringify({ fixture, calls, feedback: feedback.size, checks: '격리 사본 패치 검사·변경 충돌·후보 대조·서비스 스모크 성공과 실패' }, null, 2));
