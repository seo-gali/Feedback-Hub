import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { digest, pinned } from './workflow-hub.mjs';

export function boileropsSteps(original, sdkPath) {
  const patchPath = resolve('docs/results/boiler-ops-feedback-integration-v3.patch');
  let manifest, git, originalReady = false, gitReady = false;
  const gitCommand = (...args) => [git[0].Path, '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.autocrlf=false', '-C', original, ...args];
  const verifyGit = () => {
    for (const file of git) pinned(file.Path, file.Sha256, file.Size);
  };
  return [
    { id: '연동 패치·SDK 해시 및 SRI', run: () => {
      manifest = JSON.parse(pinned('docs/results/21-patch-manifest.json', '5359250dfda79fc2c3227dc10ea32402bcecc64168b535c07a6f519a1ad6481b'));
      const patch = pinned(patchPath, manifest.patch.sha256, manifest.patch.sizeBytes);
      const sdk = JSON.parse(pinned('docs/results/20-sdk-resource.json', '1ed97d1a9c63f4738cb01e1f392f1c5d7c792831648eb1c2a594a100348e6c6c'));
      const bytes = pinned(sdkPath, sdk.sha256, sdk.sizeBytes);
      if (`sha384-${digest(bytes, 'sha384', 'base64')}` !== sdk.integrity || !patch.includes(sdk.integrity) ||
          !manifest.changes.some(file => file.path === `frontend/public${sdk.path}` && file.afterSha256 === sdk.sha256)) {
        throw new Error('SDK 버전 또는 SRI가 패치와 일치하지 않습니다');
      }
      return { exitCode: 0, patchSha256: manifest.patch.sha256, sdkPath: sdk.path, sdkSha256: sdk.sha256, sdkIntegrity: sdk.integrity };
    } },
    { id: '원본 경로 확인', run: () => {
      original = realpathSync(original);
      const gitMetadata = lstatSync(resolve(original, '.git'));
      if (!gitMetadata.isDirectory() && !gitMetadata.isFile()) throw new Error('원본 Git 저장소 경로가 필요합니다');
      originalReady = true;
      return { exitCode: 0, path: original };
    } },
    { id: 'Git 실행 파일 확인', run: () => {
      git = JSON.parse(pinned('docs/results/21-verified-git-files.json', '7942c39680ff50a2e53ec8fe9d073ce9d91d60fad7059a52aa3942e621b1b27d')).resources.value;
      verifyGit();
      gitReady = true;
      return { exitCode: 0, version: git[0].Version, checked: git.length };
    } },
    { id: '원본 Git 상태', command: () => gitCommand('status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'), before: verifyGit,
      result: output => {
        const paths = output.split('\0').filter(Boolean).map(entry => entry.slice(3));
        const targets = new Set(manifest.changes.map(file => file.path));
        const conflicts = paths.filter(path => targets.has(path));
        return { exitCode: conflicts.length ? 1 : 0, changedPaths: paths.length, patchConflicts: conflicts };
      } },
    { id: '원본 패치 적용 가능성', independent: true, skip: () => !gitReady, command: () => gitCommand('apply', '--check', patchPath), before: () => {
      verifyGit();
      pinned(patchPath, manifest.patch.sha256, manifest.patch.sizeBytes);
    } },
    { id: '원본 변경 전 해시와 경로 충돌', independent: true, skip: () => !originalReady, run: () => {
      const conflicts = [];
      for (const file of manifest.changes) {
        const path = resolve(original, file.path);
        try {
          const entry = lstatSync(path);
          if (file.change === 'added') { conflicts.push(file.path); continue; }
          const target = relative(original, realpathSync(path));
          if (isAbsolute(target) || target === '..' || target.startsWith(`..${sep}`) ||
              !entry.isFile() || digest(readFileSync(path)) !== file.beforeSha256) conflicts.push(file.path);
        } catch (error) {
          if (error.code !== 'ENOENT' || file.change !== 'added') conflicts.push(file.path);
        }
      }
      return { exitCode: conflicts.length ? 1 : 0, checked: manifest.changes.length, conflicts };
    } }
  ];
}

function origin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('유효한 서비스 출처를 지정해 주세요'); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('서비스 출처는 HTTPS 또는 로컬 HTTP의 루트 주소여야 합니다');
  }
  return url.origin;
}

export function smokeSteps(api, admin, project, denied, submission) {
  api = origin(api);
  if (!admin) return [{ id: '서비스와 DB 상태', run: async () => {
    const response = await fetch(`${api}/api/health`, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    const body = await response.json().catch(() => null);
    return { exitCode: response.status === 200 && body?.status === 'ok' ? 0 : 1, httpStatus: response.status, apiOrigin: api };
  } }];
  const headers = { Origin: origin(admin) };
  if (project === denied || ![project, denied].every(value => /^[a-zA-Z0-9_-]{1,120}$/.test(value ?? ''))) {
    throw new Error('서로 다른 승인된 테스트 프로젝트 키 두 개가 필요합니다');
  }
  if (submission && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(submission)) throw new Error('테스트 접수 ID는 UUID여야 합니다');
  const loginName = process.env.FEEDBACK_SMOKE_LOGIN_NAME;
  const password = process.env.FEEDBACK_SMOKE_PASSWORD;
  if (!loginName || !password) throw new Error('테스트 전용 로그인 환경 변수가 필요합니다');
  let cookie, csrf;
  function request(path, { method = 'GET', body, authenticated = false } = {}) {
    return fetch(api + path, { method, redirect: 'error', signal: AbortSignal.timeout(8000), headers: {
      ...headers,
      ...(authenticated ? { Cookie: cookie, 'X-CSRF-Token': csrf } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    }, body: body && JSON.stringify(body) });
  }
  const probe = (id, path, status, authenticated = false) => ({ id, run: async () => {
    const response = await request(path, { authenticated });
    await response.body?.cancel();
    return { exitCode: response.status === status ? 0 : 1, httpStatus: response.status };
  } });
  return [
    ...smokeSteps(api),
    probe('비인증 접근 차단', '/api/v1/auth/me', 401),
    { id: '테스트 계정 로그인', run: async () => {
      const response = await request('/api/v1/auth/login', { method: 'POST', body: { login_name: loginName, password } });
      if (response.status !== 200) { await response.body?.cancel(); return { exitCode: 1, httpStatus: response.status }; }
      cookie = response.headers.getSetCookie().find(value => value.startsWith('feedback_hub_session='))?.split(';')[0];
      const data = (await response.json()).data;
      csrf = data?.csrf_token;
      if (!cookie || typeof csrf !== 'string') return { exitCode: 1, httpStatus: 200, reason: '세션 또는 CSRF 응답 누락' };
      return { exitCode: 0, httpStatus: 200 };
    } },
    probe('소속 프로젝트 열람', `/api/v1/feedback?project_key=${project}`, 200, true),
    probe('다른 프로젝트 열람 차단', `/api/v1/feedback?project_key=${denied}`, 403, true),
    { id: '테스트 프로젝트 접수·재조회', skip: !submission, run: async () => {
      const response = await request('/api/v1/feedback', { method: 'POST', authenticated: true, body: {
        project_key: project, kind: 'bug', title: '배포 점검용 접수', content: '배포 점검 전용 프로젝트에서 생성한 테스트 기록입니다.',
        client_submission_id: submission, context: { path: '/deployment-smoke' }
      } });
      if (![200, 201].includes(response.status)) { await response.body?.cancel(); return { exitCode: 1, httpStatus: response.status }; }
      const record = (await response.json()).data;
      if (!/^[0-9a-f-]{36}$/i.test(record?.id ?? '') || record.project_key !== project || record.title !== '배포 점검용 접수') return { exitCode: 1, httpStatus: response.status };
      const detail = await request(`/api/v1/feedback/${record.id}`, { authenticated: true });
      const body = await detail.json().catch(() => null);
      const matches = detail.status === 200 && body?.data?.id === record.id;
      return { exitCode: matches ? 0 : 1, httpStatus: response.status, readStatus: detail.status, submissionId: submission };
    } },
    { id: '테스트 계정 로그아웃', independent: true, skip: () => !cookie || !csrf, run: async () => {
      const response = await request('/api/v1/auth/logout', { method: 'POST', authenticated: true });
      await response.body?.cancel();
      return { exitCode: response.status === 200 ? 0 : 1, httpStatus: response.status };
    } },
    { ...probe('로그아웃 세션 재사용 차단', '/api/v1/auth/me', 401, true), independent: true, skip: () => !cookie || !csrf }
  ];
}
