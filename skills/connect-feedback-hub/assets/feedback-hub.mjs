import { createHmac } from 'node:crypto';

const maximum = 10 * 1024 * 1024;
const allowed = /^(?:feedback|notifications)(?:\/[A-Za-z0-9_-]+)*$/;
const failure = (status, code, message) => ({ status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: Buffer.from(JSON.stringify({ error: { code, message } })) });

export function feedbackHub({ FEEDBACK_HUB_URL: address, FEEDBACK_HUB_PROJECT: project, FEEDBACK_HUB_SECRET: secret } = process.env) {
  if (!address || !project || !secret) return null;
  const { protocol, hostname, href } = new URL(address);
  if (protocol !== 'https:' && !(protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname))) throw new Error('FEEDBACK_HUB_URL은 HTTPS 또는 이 PC의 주소여야 합니다.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project) || Buffer.byteLength(secret) < 32) throw new Error('FEEDBACK_HUB_PROJECT와 FEEDBACK_HUB_SECRET을 확인해 주세요.');
  const base = href.replace(/\/$/, '');
  return {
    project,
    token(userId, expiresAt = Infinity) {
      const now = Math.floor(Date.now() / 1000), encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const message = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iss: project, aud: 'feedback-hub', sub: String(userId), iat: now, exp: Math.min(now + 300, Math.floor(expiresAt)), project_key: project })}`;
      return `${message}.${createHmac('sha256', secret).update(message).digest('base64url')}`;
    },
    async forward(method, path, query, headers, body) {
      if (!['GET', 'POST', 'PATCH'].includes(method) || !allowed.test(path)) return failure(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.');
      if (body?.length > maximum) return failure(413, 'TOO_LARGE', '요청이 너무 큽니다.');
      const sent = Object.fromEntries(['authorization', 'content-type', 'x-feedback-reviewed'].filter((name) => headers[name]).map((name) => [name, headers[name]]));
      if (!sent.authorization?.startsWith('Bearer ')) return failure(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
      try {
        const response = await fetch(`${base}/api/v1/${path}${query ? `?${query}` : ''}`, { method, headers: sent, body: body?.length ? body : undefined, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
        const kept = Object.fromEntries(['content-type', 'retry-after'].filter((name) => response.headers.has(name)).map((name) => [name, response.headers.get(name)]));
        return { status: response.status, headers: { ...kept, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body: Buffer.from(await response.arrayBuffer()) };
      } catch { return failure(503, 'HUB_UNAVAILABLE', '피드백 서버에 연결하지 못했습니다.'); }
    }
  };
}

export function feedbackHandler(hub, currentUser) {
  async function handle(req, pathname, search) {
    if (!hub) return failure(404, 'NOT_CONFIGURED', '피드백 연동이 설정되지 않았습니다.');
    if (pathname === '/api/feedback-token') {
      if (req.method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청입니다.');
      const user = await currentUser(req);
      if (!user) return failure(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
      return { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ token: hub.token(user.id, user.expiresAt), project_key: hub.project }) };
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maximum) return failure(413, 'TOO_LARGE', '요청이 너무 큽니다.');
      chunks.push(chunk);
    }
    return hub.forward(req.method, pathname.slice('/feedback-api/v1/'.length), search.slice(1), req.headers, Buffer.concat(chunks));
  }
  return async (req, res, next) => {
    const { pathname, search } = new URL(req.originalUrl ?? req.url, 'http://localhost');
    if (pathname !== '/api/feedback-token' && !pathname.startsWith('/feedback-api/v1/')) return next();
    try {
      const { status, headers, body } = await handle(req, pathname, search);
      if (!res.destroyed) res.writeHead(status, headers).end(body);
    } catch (error) { next(error); }
  };
}
