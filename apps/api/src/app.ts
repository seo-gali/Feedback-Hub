import { randomBytes } from 'node:crypto';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import cors from 'cors';
import type { Pool } from 'pg';
import { argon2id, hash, verify } from 'argon2';
import { authenticate, checkCsrf, checkOrigin, csrfToken, digest, sessionActor, SESSION_COOKIE } from './auth.js';
import { HttpError, text } from './http.js';
import { feedbackRouter } from './feedback.js';
import { filesRouter } from './files.js';
import { commentsRouter } from './comments.js';
import { notificationsRouter } from './notifications.js';
import { workflowRouter } from './workflow.js';
import { handoffRouter } from './handoff.js';
import { readOperationalLimits } from './config.js';
import { requestRateLimit } from './rate-limit.js';
import { userRateLimit } from './user-rate-limit.js';
import { listMemberProjects, projectRouter } from './projects.js';

export function createApp(pool: Pool, options: { allowedOrigins: string[]; secureCookies: boolean }, env = process.env) {
  const app = express();
  const limits = readOperationalLimits(env);
  app.disable('x-powered-by');
  const cookie = { httpOnly: true, sameSite: 'lax' as const, secure: options.secureCookies, path: '/api/v1' };
  const dummyHash = hash(randomBytes(32), { type: argon2id });
  const attempts = new Map<string, { count: number; expires: number }>();

  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api', requestRateLimit(limits.ipRequests, limits.ipWindowMs, req => [req.socket.remoteAddress ?? 'local']));
  app.use(cors({ credentials: true, origin(origin, callback) {
    if (!origin || options.allowedOrigins.includes(origin)) return callback(null, true);
    callback(new HttpError(403, 'INVALID_ORIGIN', '허용되지 않은 요청 출처입니다.'));
  } }));
  const parseJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => req.method === 'POST' && /^\/api\/v1\/feedback\/[^/]+\/(?:assets|snapshots)$/.test(req.path) ? next() : parseJson(req, res, next));
  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', stage: 'feedback-core' });
  });

  app.post('/api/v1/auth/login', async (req, res) => {
    checkOrigin(req, options.allowedOrigins);
    const loginName = text(req.body?.login_name, '로그인 이름', 120).toLowerCase();
    const password = req.body?.password;
    if (typeof password !== 'string' || !password || password.length > 128) {
      throw new HttpError(400, 'INVALID_INPUT', '비밀번호 입력을 확인해 주세요.');
    }
    const key = req.socket.remoteAddress ?? 'local';
    const now = Date.now();
    let entry = attempts.get(key);
    if (!entry || entry.expires <= now) entry = { count: 0, expires: now + 15 * 60_000 };
    if (entry.count >= 20) {
      res.set('Retry-After', String(Math.ceil((entry.expires - now) / 1000)));
      throw new HttpError(429, 'RATE_LIMITED', '로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.');
    }
    entry.count++;
    if (attempts.size >= 1024 && !attempts.has(key)) attempts.delete(attempts.keys().next().value!);
    attempts.set(key, entry);
    const { rows } = await pool.query(
      `SELECT u.id,u.display_name,c.password_hash,c.disabled_at FROM local_credentials c
       JOIN users u ON u.id=c.user_id WHERE c.login_name=$1`, [loginName]
    );
    const user = rows[0];
    const valid = await verify(user?.password_hash ?? await dummyHash, password);
    if (!user || !valid || user.disabled_at) throw new HttpError(401, 'INVALID_CREDENTIALS', '로그인 정보가 올바르지 않습니다.');
    attempts.delete(key);
    const token = randomBytes(32).toString('base64url');
    await pool.query(
      `INSERT INTO admin_sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '8 hours')`, [user.id, digest(token)]
    );
    res.cookie(SESSION_COOKIE, token, { ...cookie, maxAge: 8 * 60 * 60_000 });
    res.json({ data: { user: { id: user.id, display_name: user.display_name }, csrf_token: csrfToken(token), projects: await listMemberProjects(pool, user.id) } });
  });

  app.use('/api/v1', async (req, _res, next) => {
    req.actor = await authenticate(req, pool, env);
    next();
  });
  app.use('/api/v1', userRateLimit(pool, limits.userRequests, limits.userWindowMs));
  app.use('/api/v1', (req, _res, next) => {
    const actor = req.actor!;
    if (actor.type === 'session' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      checkOrigin(req, options.allowedOrigins);
      checkCsrf(req, actor);
    }
    next();
  });
  app.get('/api/v1/auth/me', async (req, res) => {
    const actor = sessionActor(req);
    res.json({ data: { user: { id: actor.userId, display_name: actor.displayName }, csrf_token: csrfToken(actor.token), projects: await listMemberProjects(pool, actor.userId) } });
  });
  app.post('/api/v1/auth/logout', async (req, res) => {
    const actor = sessionActor(req);
    await pool.query('UPDATE admin_sessions SET revoked_at=now() WHERE token_hash=$1', [digest(actor.token)]);
    res.clearCookie(SESSION_COOKIE, cookie);
    res.json({ data: { logged_out: true } });
  });
  app.use('/api/v1/projects', projectRouter(pool, env));
  app.use('/api/v1/feedback', feedbackRouter(pool, limits.projectStorageBytes, env));
  app.use('/api/v1/feedback', filesRouter(pool, env, limits.projectStorageBytes));
  app.use('/api/v1/feedback', commentsRouter(pool, limits.projectStorageBytes));
  app.use('/api/v1/feedback', workflowRouter(pool, limits.projectStorageBytes));
  app.use('/api/v1/feedback', handoffRouter(pool, env));
  app.use('/api/v1/notifications', notificationsRouter(pool));
  app.use('/api/v1', () => { throw new HttpError(501, 'NOT_IMPLEMENTED', '이 기능은 아직 구현되지 않았습니다.'); });
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.')));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof HttpError) return void res.status(error.status).json({ error: { code: error.code, message: error.message } });
    if (error?.type === 'entity.too.large') return void res.status(413).json({ error: { code: 'TOO_LARGE', message: '요청이 너무 큽니다.' } });
    if (error?.type === 'entity.parse.failed') return void res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON 형식을 확인해 주세요.' } });
    console.error('API request failed:', error?.name ?? 'UnknownError', error?.code ?? '');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: '요청 처리에 실패했습니다.' } });
  };
  app.use(errors);
  return app;
}
