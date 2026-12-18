import { Router } from 'express';
import type { Pool } from 'pg';
import type { Actor } from './auth.js';
import { HttpError, queryInteger, uuid } from './http.js';

const joins = `FROM notifications n JOIN feedback f ON f.id=n.feedback_id JOIN projects p ON p.id=f.project_id
  LEFT JOIN feedback_comments c ON c.id=n.comment_id AND c.feedback_id=n.feedback_id LEFT JOIN users u ON u.id=n.actor_id`;

function scope(actor: Actor, values: unknown[]) {
  values.push(actor.userId);
  const owner = `n.recipient_id=$${values.length} AND (n.comment_id IS NULL OR c.id IS NOT NULL)`;
  if (actor.type === 'session') return `${owner} AND EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=f.project_id AND m.user_id=n.recipient_id)`;
  values.push(actor.projectId);
  return `${owner} AND f.project_id=$${values.length} AND f.requester_id=n.recipient_id AND c.visibility='public' AND n.type IN ('mention','reply')`;
}

export function notificationsRouter(pool: Pool) {
  const router = Router();
  router.get('/unread-count', async (req, res) => {
    const values: unknown[] = [], where = scope(req.actor!, values);
    const { rows } = await pool.query(`SELECT count(*)::int AS count ${joins} WHERE ${where} AND n.read_at IS NULL`, values);
    res.json({ data: rows[0] });
  });
  router.get('/', async (req, res) => {
    const values: unknown[] = [], conditions = [scope(req.actor!, values)];
    const filter = req.query.filter ?? 'all';
    if (!['all', 'assigned', 'mentions', 'unread'].includes(filter as string)) throw new HttpError(400, 'INVALID_INPUT', '알림 필터를 확인해 주세요.');
    if (filter === 'assigned') conditions.push("n.type IN ('assigned','comment','re_requested')");
    if (filter === 'mentions') conditions.push("n.type='mention'");
    if (filter === 'unread') conditions.push('n.read_at IS NULL');
    const limit = queryInteger(req.query.limit, 20, 100), page = queryInteger(req.query.page, 1, Number.MAX_SAFE_INTEGER), offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) throw new HttpError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.');
    const where = conditions.join(' AND ');
    const total = (await pool.query(`SELECT count(*)::int AS total ${joins} WHERE ${where}`, values)).rows[0].total;
    values.push(limit, offset);
    const { rows } = await pool.query(`SELECT n.id,n.type,n.feedback_id,n.comment_id,n.read_at,n.created_at,p.project_key,f.title AS feedback_title,
      u.display_name AS actor_name,left(c.content,160) AS comment_preview ${joins} WHERE ${where} ORDER BY n.created_at DESC,n.id DESC LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
    res.json({ data: { items: rows, page, limit, total } });
  });
  router.patch('/read-all', async (req, res) => {
    const values: unknown[] = [], where = scope(req.actor!, values);
    const result = await pool.query(`WITH visible AS(SELECT n.id ${joins} WHERE ${where})
      UPDATE notifications SET read_at=now() WHERE id IN(SELECT id FROM visible) AND read_at IS NULL`, values);
    res.json({ data: { updated: result.rowCount } });
  });
  router.patch('/:id/read', async (req, res) => {
    const values: unknown[] = [], where = scope(req.actor!, values);
    values.push(uuid(req.params.id, '알림 ID'));
    const result = await pool.query(`WITH visible AS(SELECT n.id ${joins} WHERE ${where}) UPDATE notifications SET read_at=coalesce(read_at,now())
      WHERE id=$${values.length} AND id IN(SELECT id FROM visible) RETURNING id,read_at`, values);
    if (!result.rowCount) throw new HttpError(404, 'NOT_FOUND', '알림을 찾을 수 없습니다.');
    res.json({ data: result.rows[0] });
  });
  return router;
}
