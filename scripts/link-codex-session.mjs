import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function codexMetadata(path) {
  const file = await open(path, 'r');
  try {
    if (!(await file.stat()).isFile()) throw new Error('세션 파일이 필요합니다.');
    const parts = [];
    let size = 0;
    while (true) {
      const buffer = Buffer.alloc(4096);
      const { bytesRead } = await file.read(buffer);
      if (!bytesRead) break;
      const chunk = buffer.subarray(0, bytesRead), end = chunk.indexOf(10);
      const part = end < 0 ? chunk : chunk.subarray(0, end);
      size += part.length;
      if (size > 512 * 1024) throw new Error('세션 메타데이터가 너무 큽니다.');
      parts.push(part);
      if (end >= 0) break;
    }
    const record = JSON.parse(Buffer.concat(parts).toString('utf8'));
    const metadata = record.payload;
    const id = metadata?.id ?? metadata?.session_id;
    const time = new Date(metadata?.timestamp ?? record.timestamp);
    if (record.type !== 'session_meta' || typeof metadata?.originator !== 'string' || !/^codex(?:$|[-_ ])/i.test(metadata.originator) ||
        typeof id !== 'string' || typeof metadata.cwd !== 'string' || !Number.isFinite(time.valueOf())) {
      throw new Error('Codex 메타데이터를 확인할 수 없습니다.');
    }
    return { tool: 'Codex', session_id: id, model: typeof metadata.model === 'string' ? metadata.model : null,
      working_directory: metadata.cwd, activity_at: time.toISOString() };
  } finally { await file.close(); }
}

function origin(value) {
  const url = new URL(value);
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (url.origin !== value || (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) throw new Error();
  return url.origin;
}

async function main() {
  const [project, path, ...extra] = process.argv.slice(2);
  if (!project || !path || !path.endsWith('.jsonl') || extra.length) {
    throw new Error('사용법은 node scripts/link-codex-session.mjs <프로젝트 키> <Codex 세션 JSONL> 입니다.');
  }
  let metadata;
  try { metadata = await codexMetadata(path); } catch { throw new Error('선택한 파일의 Codex 세션 메타데이터를 확인할 수 없습니다.'); }
  const { FEEDBACK_ACTIVITY_API_ORIGIN, FEEDBACK_ACTIVITY_ADMIN_ORIGIN, FEEDBACK_ACTIVITY_LOGIN_NAME, FEEDBACK_ACTIVITY_PASSWORD } = process.env;
  if (!FEEDBACK_ACTIVITY_LOGIN_NAME || !FEEDBACK_ACTIVITY_PASSWORD) throw new Error('개발 활동 등록용 Hub 로그인 환경 변수가 필요합니다.');
  let api, admin;
  try { api = origin(FEEDBACK_ACTIVITY_API_ORIGIN); admin = origin(FEEDBACK_ACTIVITY_ADMIN_ORIGIN); }
  catch { throw new Error('개발 활동 API 및 Admin 출처를 확인해 주세요.'); }
  const request = (route, headers, body) => fetch(`${api}/api/v1${route}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { Origin: admin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }).catch(() => { throw new Error('Feedback Hub API에 연결할 수 없습니다.'); });
  const login = await request('/auth/login', {}, { login_name: FEEDBACK_ACTIVITY_LOGIN_NAME, password: FEEDBACK_ACTIVITY_PASSWORD });
  if (!login.ok) throw new Error(`Hub 로그인 실패 (HTTP ${login.status})`);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  let csrf;
  try { csrf = (await login.json()).data.csrf_token; } catch { throw new Error('Hub 세션 응답을 확인할 수 없습니다.'); }
  if (!cookie?.startsWith('feedback_hub_session=') || typeof csrf !== 'string') throw new Error('Hub 세션 응답을 확인할 수 없습니다.');
  const headers = { Cookie: cookie, 'X-CSRF-Token': csrf };
  let logout;
  try {
    const result = await request(`/projects/${encodeURIComponent(project)}/development-sessions`, headers, metadata);
    if (!result.ok) throw new Error(`Codex 세션 등록 실패 (HTTP ${result.status})`);
  } finally { logout = await request('/auth/logout', headers).catch(() => null); }
  if (!logout?.ok) throw new Error('Codex 세션을 등록했으나 Hub 로그아웃을 확인하지 못했습니다.');
  console.log('Codex 세션 등록 및 Hub 로그아웃 확인');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
