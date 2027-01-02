import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import type { Pool } from 'pg';
import { authenticate, checkCsrf, checkOrigin } from './auth.js';
import { clientAddress } from './client-address.js';
import { commentsRouter } from './comments.js';
import { readOperationalLimits } from './config.js';
import { errorResponse } from './error-response.js';
import { evidenceRouter } from './evidence.js';
import { feedbackRouter } from './feedback.js';
import { filesRouter } from './files.js';
import { handoffRouter } from './handoff.js';
import { HttpError } from './http.js';
import { notificationsRouter } from './notifications.js';
import { projectRouter } from './projects.js';
import { requestRateLimit } from './rate-limit.js';
import { loginRouter, sessionRouter } from './sessions.js';
import { userRateLimit } from './user-rate-limit.js';
import { workflowRouter } from './workflow.js';

const ownsBodyParser = /^\/api\/v1\/feedback\/[^/]+\/(?:assets|snapshots)$/;

export function createApp(pool: Pool, options: { allowedOrigins: string[]; secureCookies: boolean }, env = process.env) {
  const app = express();
  const limits = readOperationalLimits(env);
  const address = clientAddress(env.FEEDBACK_PROXY_SECRET);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    if (options.secureCookies) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.use('/api', (_req, res, next) => { res.set({ 'X-Request-ID': randomUUID(), 'Cache-Control': 'no-store' }); next(); });
  app.use(cors({ credentials: true, preflightContinue: true, origin: options.allowedOrigins, exposedHeaders: ['Retry-After', 'X-Request-ID', 'X-Content-SHA256'] }));
  app.use('/api', requestRateLimit(limits.ipRequests, limits.ipWindowMs, (req) => [address(req)]));
  app.use('/api', (req, res, next) => {
    if (req.get('Origin')) checkOrigin(req, options.allowedOrigins);
    if (req.method === 'OPTIONS') res.sendStatus(204); else next();
  });
  const parseJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => req.method === 'POST' && ownsBodyParser.test(req.path) ? next() : parseJson(req, res, next));

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', stage: 'feedback-core' });
  });
  app.use('/api/v1/auth', loginRouter(pool, options, address));

  app.use('/api/v1', async (req, _res, next) => {
    req.actor = await authenticate(req, pool, env);
    next();
  });
  app.use('/api/v1', userRateLimit(pool, limits.userRequests, limits.userWindowMs));
  app.use('/api/v1', (req, _res, next) => {
    if (req.actor!.type === 'session' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      checkOrigin(req, options.allowedOrigins);
      checkCsrf(req, req.actor!);
    }
    next();
  });
  app.use('/api/v1/auth', sessionRouter(pool, options.secureCookies));
  app.use('/api/v1/projects', projectRouter(pool, env));
  app.use('/api/v1/feedback', feedbackRouter(pool, limits.projectStorageBytes, env), filesRouter(pool, env, limits.projectStorageBytes),
    commentsRouter(pool, limits.projectStorageBytes), workflowRouter(pool, limits.projectStorageBytes), evidenceRouter(pool, env), handoffRouter(pool, env));
  app.use('/api/v1/notifications', notificationsRouter(pool));
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.')));
  app.use(errorResponse);
  return app;
}
