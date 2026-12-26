import { Router } from 'express';
import type { Pool } from 'pg';
import { feedbackImage, privateStorageRoot } from './asset-storage.js';
import { sessionActor } from './auth.js';
import { transaction } from './db.js';
import { feedbackForActor } from './feedback-access.js';
import { HttpError, inputObject, text, uuid } from './http.js';

const evidenceColumns = 'e.id,e.author_id,u.display_name AS author_name,e.before_asset_id,e.after_asset_id,e.commit_hash,e.commit_message,e.root_cause,e.change_summary,e.verification,e.requester_reply_draft,e.created_at';

export function evidenceRouter(pool: Pool, env: Readonly<Record<string, string | undefined>>) {
  const router = Router(), root = privateStorageRoot(env);
  router.get('/:id/evidence', async (req, res) => {
    sessionActor(req); const record = await feedbackForActor(pool, req.actor!, uuid(req.params.id, '피드백 ID'));
    const { rows } = await pool.query(`SELECT ${evidenceColumns} FROM feedback_evidence e JOIN users u ON u.id=e.author_id WHERE e.feedback_id=$1 ORDER BY e.created_at,e.id`, [record.id]);
    res.json({ data: rows });
  });
  router.post('/:id/evidence', async (req, res) => {
    sessionActor(req); const id = uuid(req.params.id, '피드백 ID'), body = inputObject(req.body);
    const cause = text(body.root_cause, '원인', 10000), summary = text(body.change_summary, '변경 내용', 10000), verification = text(body.verification, '수동 검증 기록', 10000);
    const commit = body.commit_hash == null || body.commit_hash === '' ? null : text(body.commit_hash, '커밋 SHA', 64);
    if (commit && !/^[0-9a-f]{7,64}$/i.test(commit)) throw new HttpError(400, 'INVALID_INPUT', '커밋 SHA 형식을 확인해 주세요.');
    const optional = (value: unknown, name: string, limit: number) => value == null || value === '' ? null : text(value, name, limit);
    const message = optional(body.commit_message, '커밋 설명', 2000), draft = optional(body.requester_reply_draft, '답변 초안', 10000);
    const before = body.before_asset_id == null ? null : uuid(body.before_asset_id, '수정 전 이미지'), after = body.after_asset_id == null ? null : uuid(body.after_asset_id, '수정 후 이미지');
    const result = await transaction(pool, async (client) => {
      await feedbackForActor(client, req.actor!, id, true);
      for (const assetId of [before, after]) {
        if (assetId && !await feedbackImage(client, root, id, assetId)) throw new HttpError(400, 'INVALID_ASSET', '같은 피드백의 검증된 이미지를 지정해 주세요.');
      }
      const { rows } = await client.query(`INSERT INTO feedback_evidence(feedback_id,author_id,before_asset_id,after_asset_id,commit_hash,commit_message,root_cause,change_summary,verification,requester_reply_draft)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [id, req.actor!.userId, before, after, commit, message, cause, summary, verification, draft]);
      await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'evidence_added',$3)", [id, req.actor!.userId, { evidence_id: rows[0].id }]);
      return (await client.query(`SELECT ${evidenceColumns} FROM feedback_evidence e JOIN users u ON u.id=e.author_id WHERE e.id=$1`, [rows[0].id])).rows[0];
    });
    res.status(201).json({ data: result });
  });
  return router;
}
