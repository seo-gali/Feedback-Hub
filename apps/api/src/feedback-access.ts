import type { Pool } from 'pg';
import type { Actor } from './auth.js';
import { HttpError } from './http.js';

export const feedbackColumns = `f.id,f.project_id,p.project_key,f.requester_id,u.display_name AS requester_name,
  f.assignee_id,a.display_name AS assignee_name,f.kind,f.title,f.content,f.status,f.version,f.created_at,f.updated_at,
  jsonb_build_object('path',f.page_path,'screen_id',f.screen_id,'app_version',f.app_version) ||
  CASE WHEN f.source='native' THEN jsonb_build_object('source','native','environment',f.environment)
    ELSE jsonb_strip_nulls(jsonb_build_object('viewport',f.environment->'viewport','scroll',f.environment->'scroll','browser',f.environment->'browser')) END AS context`;
export const feedbackJoins = `FROM feedback f JOIN projects p ON p.id=f.project_id JOIN users u ON u.id=f.requester_id LEFT JOIN users a ON a.id=f.assignee_id`;

export function feedbackVisibility(actor: Actor, values: unknown[]) {
  values.push(actor.userId);
  if (actor.type === 'session') return `EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=f.project_id AND m.user_id=$${values.length})`;
  const userParameter = values.length;
  values.push(actor.projectId);
  return `f.requester_id=$${userParameter} AND f.project_id=$${values.length}`;
}

export async function feedbackForActor(database: Pick<Pool, 'query'>, actor: Actor, id: string, lock = false) {
  const values: unknown[] = [id];
  const scope = feedbackVisibility(actor, values);
  const { rows } = await database.query(`SELECT ${feedbackColumns} ${feedbackJoins} WHERE f.id=$1 AND ${scope}${lock ? ' FOR UPDATE OF f' : ''}`, values);
  if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '피드백을 찾을 수 없습니다.');
  return rows[0];
}
