import type { ProjectRole } from '@feedback-hub/contracts';

export interface Project { id: string; project_key: string; name: string; role: ProjectRole }
export interface Member { id: string; display_name: string; role: ProjectRole }
export interface Session { user: { id: string; display_name: string }; projects: Project[]; csrf_token: string }

let csrfToken = '';
const baseUrl = `${(import.meta.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '')}/api/v1`;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const errorMessage = (reason: unknown) => reason instanceof ApiError ? reason.message : '요청을 완료하지 못했습니다. 다시 시도해 주세요.';

async function send(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', init.body instanceof Blob ? init.body.type : 'application/json');
  if (csrfToken && init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
  const timeout = AbortSignal.timeout(60_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: 'include', signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } catch (reason) {
    init.signal?.throwIfAborted();
    throw new ApiError(0, timeout.aborted ? '응답이 늦어지고 있습니다. 잠시 후 다시 시도해 주세요.' : '서버에 연결하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
  }
  if (response.ok) return response;
  if (response.status === 401 && path !== '/auth/login') {
    csrfToken = '';
    window.dispatchEvent(new Event('hub:session-expired'));
  }
  const message = await response.json().then((body) => body.error?.message as string | undefined, () => undefined);
  throw new ApiError(response.status, message ?? '요청을 완료하지 못했습니다. 다시 시도해 주세요.');
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await (await send(path, init)).json();
  if (typeof data?.csrf_token === 'string') csrfToken = data.csrf_token;
  if (path === '/auth/logout') csrfToken = '';
  return data as T;
}
export const post = <T,>(path: string, body: unknown, method = 'POST') => api<T>(path, { method, body: JSON.stringify(body) });

export const apiFile = async (path: string, signal?: AbortSignal) => (await send(path, { signal })).blob();

export function saveFile(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function downloadHandoff(feedbackId: string) {
  const response = await send(`/feedback/${feedbackId}/handoff.zip`), blob = await response.blob();
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== response.headers.get('X-Content-SHA256')) throw new ApiError(409, 'ZIP 해시 검증에 실패했습니다. 다시 내려받아 주세요.');
  saveFile(blob, `feedback-${feedbackId}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.zip`);
}
