export interface Project { id: string; project_key: string; name: string; role: 'member' | 'admin' }
export interface Session { user: { id: string; display_name: string }; projects: Project[]; csrf_token: string }

let csrfToken = '';
function expireSession() {
  csrfToken = '';
  window.dispatchEvent(new Event('hub:session-expired'));
}
const baseUrl = `${(import.meta.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '')}/api/v1`;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', init.body instanceof Blob ? init.body.type : 'application/json');
  if (csrfToken && init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
  const timeout = AbortSignal.timeout(60000);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: 'include',
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  if (response.status === 401 && path !== '/auth/login') expireSession();
  const body = await response.json();
  if (!response.ok) {
    throw new ApiError(response.status, body.error?.message ?? '요청 처리에 실패했습니다.');
  }
  const csrf = body.data?.csrf_token;
  if (typeof csrf === 'string') csrfToken = csrf;
  if (path === '/auth/logout') csrfToken = '';
  return body.data as T;
}

export async function apiFile(path: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`${baseUrl}${path}`, { credentials: 'include', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') expireSession();
    const body = await response.json();
    throw new ApiError(response.status, body.error?.message ?? '자료를 가져오지 못했습니다.');
  }
  const blob = await response.blob();
  if (path.endsWith('/handoff.zip')) {
    const expected = response.headers.get('X-Content-SHA256');
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (!expected || !/^[a-f0-9]{64}$/.test(expected) || actual !== expected) throw new ApiError(409, 'ZIP 해시 검증에 실패했습니다. 다운로드를 중단했습니다.');
  }
  return blob;
}
