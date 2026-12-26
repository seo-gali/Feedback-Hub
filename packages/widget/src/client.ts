export class WidgetError extends Error {}

const byStatus: Record<number, string> = {
  401: '로그인이 만료되었습니다. 서비스에서 다시 로그인해 주세요.',
  403: '이 프로젝트의 피드백을 볼 권한이 없습니다.',
  429: '요청이 많습니다. 잠시 후 다시 시도해 주세요.'
};
const byCode: Record<string, string> = {
  PROJECT_STORAGE_LIMIT: '프로젝트 저장 공간이 가득 찼습니다. 관리자에게 문의해 주세요.',
  IDEMPOTENCY_CONFLICT: '이미 등록된 댓글과 내용이 다릅니다. 대화를 새로 고쳐 확인해 주세요.',
  VERSION_CONFLICT: '다른 변경이 먼저 저장되었습니다. 피드백을 다시 열어 주세요.',
  ASSET_INTEGRITY: '저장된 파일이 손상되었습니다. 관리자에게 문의해 주세요.'
};

export function widgetClient(address: string, getToken: () => Promise<string>, signal: AbortSignal) {
  const endpoint = new URL(address, location.href);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)))) {
    throw new Error('FeedbackWidget API 주소 확인 필요');
  }
  const baseUrl = endpoint.href.replace(/\/$/, '');
  return async <T>(path: string, body?: unknown, method: 'GET' | 'POST' | 'PATCH' = body === undefined ? 'GET' : 'POST'): Promise<T> => {
    let token: string;
    try { token = await getToken(); }
    catch { throw new WidgetError('로그인 상태를 확인한 뒤 다시 시도해 주세요.'); }
    signal.throwIfAborted();
    if (typeof token !== 'string' || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      throw new WidgetError('로그인 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
    }
    const image = body instanceof Blob;
    const response = await fetch(`${baseUrl}${path}`, {
      method, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : image ? { 'Content-Type': body.type, 'X-Feedback-Reviewed': 'true' } : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : image ? body : JSON.stringify(body)
    });
    if (response.ok) return (await response.json()).data as T;
    const code = await response.json().then((value) => value.error?.code as string, () => '');
    throw new WidgetError(byStatus[response.status] ?? byCode[code] ?? '요청을 완료하지 못했습니다. 다시 시도해 주세요.');
  };
}
