import { Router } from 'express';
import type { Pool } from 'pg';
import { feedbackForActor } from './feedback-access.js';
import { HttpError, inputObject, text, uuid } from './http.js';
import { transaction } from './db.js';
import { notifyReRequested } from './notification-writes.js';
import { assertProjectStorage } from './storage-quota.js';

export function workflowRouter(pool: Pool, maxProjectBytes: number) {
  const router = Router();
  router.post('/:id/re-request', async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID'), body = inputObject(req.body);
    if (typeof body.expected_version !== 'number' || !Number.isSafeInteger(body.expected_version) || body.expected_version < 1) throw new HttpError(400, 'INVALID_INPUT', 'expected_version을 확인해 주세요.');
    const content = body.content === undefined || body.content === '' ? null : text(body.content, '재요청 내용', 5000);
    const result = await transaction(pool, async (client) => {
      const record = await feedbackForActor(client, req.actor!, id, true);
      if (record.requester_id !== req.actor!.userId) throw new HttpError(403, 'FORBIDDEN', '피드백 작성자만 재요청할 수 있습니다.');
      if (record.version !== body.expected_version) throw new HttpError(409, 'VERSION_CONFLICT', '최신 피드백을 다시 조회해 주세요.');
      if (!['done', 'hold'].includes(record.status)) throw new HttpError(400, 'INVALID_STATUS_TRANSITION', '반영됨·보류 상태에서 재요청할 수 있습니다.');
      if (content) await assertProjectStorage(client, record.project_id, Buffer.byteLength(content), maxProjectBytes);
      const updated = await client.query("UPDATE feedback SET status='re_requested',version=version+1,updated_at=now() WHERE id=$1 AND version=$2", [id, body.expected_version]);
      if (updated.rowCount !== 1) throw new HttpError(409, 'VERSION_CONFLICT', '최신 피드백을 다시 조회해 주세요.');
      let commentId: string | null = null;
      if (content) commentId = (await client.query("INSERT INTO feedback_comments(feedback_id,author_id,content,visibility) VALUES($1,$2,$3,'public') RETURNING id", [id, req.actor!.userId, content])).rows[0].id;
      await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'re_requested',$3)", [id, req.actor!.userId, { from: record.status, to: 're_requested' }]);
      await notifyReRequested(client, record, req.actor!.userId, commentId);
      return feedbackForActor(client, req.actor!, id);
    });
    res.json({ data: result });
  });
  return router;
}
