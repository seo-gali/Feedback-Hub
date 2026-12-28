import { Router } from 'express';
import type { Pool } from 'pg';
import { uuid } from './http.js';
import { requestRateLimit } from './rate-limit.js';

export function userRateLimit(pool: Pool, max: number, windowMs: number) {
  const router = Router();
  router.use('/feedback/:id', async (req, res, next) => {
    if (req.actor!.type === 'requester') return next();
    let id: string;
    try { id = uuid(req.params.id, '피드백 ID'); } catch { return next(); }
    const { rows } = await pool.query('SELECT project_id FROM feedback WHERE id=$1', [id]);
    res.locals.rateProject = rows[0]?.project_id;
    next();
  });
  router.use('/projects/:key', (req, res, next) => { res.locals.rateProjectKey = req.params.key; next(); });
  router.use('/feedback', (req, res, next) => {
    if (req.path === '/') res.locals.rateProjectKey = req.method === 'POST' ? req.body?.project_key : req.query.project_key;
    next();
  });
  const limiter = requestRateLimit(max, windowMs, req => req.res!.locals.rateKeys);
  router.use(async (req, res, next) => {
    const actor = req.actor!;
    if (actor.type === 'requester') res.locals.rateKeys = [`${actor.projectId}:${actor.userId}`];
    else {
      const { rows } = await pool.query(`SELECT m.project_id,p.project_key FROM project_members m JOIN projects p ON p.id=m.project_id WHERE m.user_id=$1`, [actor.userId]);
      const scoped = rows.filter(row => row.project_id === res.locals.rateProject || (typeof res.locals.rateProjectKey === 'string' && row.project_key === res.locals.rateProjectKey));
      res.locals.rateKeys = (scoped.length ? scoped : rows).map(row => `${row.project_id}:${actor.userId}`);
      if (!res.locals.rateKeys.length) res.locals.rateKeys = [`unassigned:${actor.userId}`];
    }
    limiter(req, res, next);
  });
  return router;
}
