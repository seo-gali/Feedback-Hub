import type { PoolClient } from 'pg';
import { HttpError } from './http.js';

export async function assertProjectStorage(client: PoolClient, projectId: string, additionalBytes: number, maxBytes: number) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('feedback-storage:' || $1,0))", [projectId]);
  const { rows } = await client.query(`SELECT (
    coalesce((SELECT sum(a.size_bytes) FROM feedback_assets a JOIN feedback f ON f.id=a.feedback_id WHERE f.project_id=$1),0)
    + coalesce((SELECT sum(octet_length(f.content)) FROM feedback f WHERE f.project_id=$1),0)
    + coalesce((SELECT sum(octet_length(c.content)) FROM feedback_comments c JOIN feedback f ON f.id=c.feedback_id WHERE f.project_id=$1),0)
    )::text AS bytes`, [projectId]);
  if (BigInt(rows[0].bytes) + BigInt(additionalBytes) > BigInt(maxBytes)) {
    throw new HttpError(413, 'PROJECT_STORAGE_LIMIT', '프로젝트 저장량 한도를 초과했습니다.');
  }
}
