import { Router } from 'express';
import type { Pool } from 'pg';
import { feedbackForActor } from './feedback-access.js';
import { transaction } from './db.js';
import { HttpError, inputObject, text, uuid, queryInteger } from './http.js';
import { notifyComment } from './notification-writes.js';
import { assertProjectStorage } from './storage-quota.js';

const commentSelection = `SELECT c.id,c.author_id,u.display_name AS author_name,c.content,c.visibility,c.created_at,
  CASE WHEN c.author_id=$2 THEN 'requester' ELSE 'member' END AS author_kind,
  coalesce(jsonb_agg(jsonb_build_object('user_id',m.mentioned_user_id,'display_name',mu.display_name) ORDER BY mu.display_name,m.mentioned_user_id)
    FILTER(WHERE m.mentioned_user_id IS NOT NULL),'[]'::jsonb) AS mentions
  FROM feedback_comments c JOIN users u ON u.id=c.author_id
  LEFT JOIN feedback_mentions m ON m.comment_id=c.id LEFT JOIN users mu ON mu.id=m.mentioned_user_id`;

export function commentsRouter(pool: Pool, maxProjectBytes: number) {
  const router = Router();
  router.get('/:id/comments', async (req, res) => {
    const record = await feedbackForActor(pool, req.actor!, uuid(req.params.id, '피드백 ID'));
    const scope = req.actor!.type === 'requester' ? " AND c.visibility='public'" : '';
    const total = (await pool.query(`SELECT count(*)::int AS total FROM feedback_comments c WHERE c.feedback_id=$1${scope}`, [record.id])).rows[0].total;
    const limit = queryInteger(req.query.limit, 50, 100);
    let defaultPage = Math.max(1, Math.ceil(total / limit));
    if (req.query.focus_comment_id !== undefined && req.query.page === undefined) {
      const target = await pool.query(`SELECT (SELECT count(*)::int FROM feedback_comments c WHERE c.feedback_id=$1${scope}
        AND (c.created_at,c.id)<(target.created_at,target.id)) AS position FROM feedback_comments target WHERE target.feedback_id=$1 AND target.id=$2${req.actor!.type === 'requester' ? " AND target.visibility='public'" : ''}`,
      [record.id, uuid(req.query.focus_comment_id, '댓글 ID')]);
      if (!target.rows[0]) throw new HttpError(404, 'NOT_FOUND', '댓글을 찾을 수 없습니다.');
      defaultPage = Math.floor(target.rows[0].position / limit) + 1;
    }
    const page = queryInteger(req.query.page, defaultPage, Number.MAX_SAFE_INTEGER);
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) throw new HttpError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.');
    const comments = await pool.query(`${commentSelection} WHERE c.feedback_id=$1${scope}
      GROUP BY c.id,u.id ORDER BY c.created_at,c.id LIMIT $3 OFFSET $4`, [record.id, record.requester_id, limit, offset]);
    const events = await pool.query(`SELECT e.id,e.actor_id,u.display_name AS actor_name,e.event_type,e.payload,e.created_at,
      assigned_from.display_name AS from_name,assigned_to.display_name AS to_name FROM feedback_events e LEFT JOIN users u ON u.id=e.actor_id
      LEFT JOIN users assigned_from ON e.event_type='assigned' AND assigned_from.id::text=e.payload->>'from'
      LEFT JOIN users assigned_to ON e.event_type='assigned' AND assigned_to.id::text=e.payload->>'to'
      WHERE e.feedback_id=$1${req.actor!.type === 'requester' ? " AND e.event_type IN ('created','assigned','status_changed','re_requested')" : ''}
      ORDER BY e.created_at,e.id`, [record.id]);
    res.json({ data: { items: comments.rows, events: events.rows, page, limit, total } });
  });

  router.post('/:id/comments', async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID'), body = inputObject(req.body);
    const submissionId = body.client_submission_id === undefined ? null : uuid(body.client_submission_id, '댓글 재시도 ID');
    const content = body.content; text(content, '댓글', 5000);
    const visibility = body.visibility ?? 'public';
    if (!['public', 'internal'].includes(visibility as string)) throw new HttpError(400, 'INVALID_INPUT', '댓글 공개 범위를 확인해 주세요.');
    if (req.actor!.type === 'requester' && visibility !== 'public') throw new HttpError(403, 'FORBIDDEN', '요청자는 공개 댓글만 작성할 수 있습니다.');
    const input = body.mentioned_user_ids ?? [];
    if (!Array.isArray(input) || input.length > 20) throw new HttpError(400, 'INVALID_INPUT', '멘션 대상을 확인해 주세요.');
    const mentions = [...new Set(input.map((value) => uuid(value, '멘션 사용자')))].sort();
    const result = await transaction(pool, async (client) => {
      const record = await feedbackForActor(client, req.actor!, id, true);
      if (submissionId) {
        const existing = await client.query(`SELECT c.id,c.content,c.visibility,
          ARRAY(SELECT m.mentioned_user_id::text FROM feedback_mentions m WHERE m.comment_id=c.id ORDER BY m.mentioned_user_id) AS mentions
          FROM feedback_comments c WHERE c.feedback_id=$1 AND c.author_id=$2 AND c.client_submission_id=$3`, [id, req.actor!.userId, submissionId]);
        const previous = existing.rows[0];
        if (previous) {
          if (previous.content !== content || previous.visibility !== visibility || JSON.stringify(previous.mentions) !== JSON.stringify(mentions)) {
            throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', '같은 댓글 재시도 ID에 다른 내용을 사용할 수 없습니다.');
          }
          const saved = await client.query(`${commentSelection} WHERE c.feedback_id=$1 AND c.id=$3 GROUP BY c.id,u.id`, [id, record.requester_id, previous.id]);
          return { comment: saved.rows[0], created: false };
        }
      }
      if (mentions.length) {
        const members = await client.query('SELECT user_id FROM project_members WHERE project_id=$1 AND user_id=ANY($2::uuid[])', [record.project_id, mentions]);
        if (members.rowCount !== mentions.length) throw new HttpError(400, 'INVALID_MENTION', '같은 프로젝트 구성원만 멘션할 수 있습니다.');
        if (req.actor!.type === 'requester') {
          const visible = await client.query(`SELECT u.id FROM users u WHERE u.id=ANY($2::uuid[]) AND
            (u.id=$3 OR EXISTS(SELECT 1 FROM feedback_comments c WHERE c.feedback_id=$1 AND c.visibility='public' AND c.author_id=u.id)
            OR EXISTS(SELECT 1 FROM feedback_mentions m JOIN feedback_comments c ON c.id=m.comment_id WHERE c.feedback_id=$1 AND c.visibility='public' AND m.mentioned_user_id=u.id))`, [id, mentions, record.assignee_id]);
          if (visible.rowCount !== mentions.length) throw new HttpError(403, 'FORBIDDEN', '공개 대화 참여자·현재 담당자만 멘션할 수 있습니다.');
        }
      }
      await assertProjectStorage(client, record.project_id, Buffer.byteLength(content as string), maxProjectBytes);
      const { rows } = await client.query('INSERT INTO feedback_comments(feedback_id,author_id,content,visibility,client_submission_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [id, req.actor!.userId, content, visibility, submissionId]);
      if (mentions.length) await client.query('INSERT INTO feedback_mentions(comment_id,mentioned_user_id) SELECT $1,unnest($2::uuid[])', [rows[0].id, mentions]);
      await notifyComment(client, record, { id: rows[0].id, author_id: req.actor!.userId, visibility: visibility as string }, mentions);
      const saved = await client.query(`${commentSelection} WHERE c.feedback_id=$1 AND c.id=$3 GROUP BY c.id,u.id`, [id, record.requester_id, rows[0].id]);
      return { comment: saved.rows[0], created: true };
    });
    res.status(result.created ? 201 : 200).json({ data: result.comment });
  });
  return router;
}
