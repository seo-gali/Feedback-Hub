import { Router } from 'express';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, FEEDBACK_TRANSITIONS, type FeedbackKind, type FeedbackStatus } from '@feedback-hub/contracts';
import { projectAdmin, projectMembership } from './auth.js';
import { feedbackColumns, feedbackForActor, feedbackJoins, feedbackVisibility } from './feedback-access.js';
import { transaction } from './db.js';
import { HttpError, inputObject, text, uuid, queryInteger } from './http.js';
import { notifyAssigned } from './notification-writes.js';
import { assertProjectStorage } from './storage-quota.js';
import { secretRedactor } from './redaction.js';

async function creationProject(pool: Pool, req: Request, key: string) {
  if (req.actor!.type === 'session') return projectMembership(pool, req, key);
  const { rows } = await pool.query('SELECT id,project_key FROM projects WHERE id=$1 AND project_key=$2', [req.actor!.projectId, key]);
  if (!rows[0]) throw new HttpError(403, 'FORBIDDEN', '프로젝트 접근 권한이 없습니다.');
  return rows[0];
}

function contextData(value: unknown, req: Request, redact: (value: string) => string) {
  const context = inputObject(value);
  if (context.source === 'native') {
    const invalid = () => new HttpError(400, 'INVALID_INPUT', '네이티브 앱 버전·실행 환경을 확인해 주세요.');
    if (Object.keys(context).some((key) => !['source', 'app_version', 'environment'].includes(key))) throw invalid();
    const input = inputObject(context.environment);
    if (Object.keys(input).some((key) => !['os', 'architecture', 'runtime'].includes(key))) throw invalid();
    const environment = { os: redact(text(input.os, '운영체제', 120)),
      ...(input.architecture === undefined ? {} : { architecture: redact(text(input.architecture, '아키텍처', 80)) }),
      ...(input.runtime === undefined ? {} : { runtime: redact(text(input.runtime, '런타임', 120)) }) };
    return { path: null, screenId: null, appVersion: redact(text(context.app_version, '앱 버전', 120)), environment, source: 'native' };
  }
  if (context.source !== undefined && context.source !== 'web') throw new HttpError(400, 'INVALID_INPUT', '피드백 접수 출처를 확인해 주세요.');
  const rawPath = text(context.path, '화면 경로', 2000);
  const path = rawPath.split(/[?#]/, 1)[0];
  if (!path.startsWith('/') || path.startsWith('//') || /[\x00-\x1f\\]/.test(path)) throw new HttpError(400, 'INVALID_INPUT', '화면 경로를 확인해 주세요.');
  const environment: Record<string, unknown> = { browser: (req.get('user-agent') ?? '').slice(0, 512) };
  for (const field of ['viewport', 'scroll'] as const) {
    if (context[field] === undefined) continue;
    const source = inputObject(context[field]);
    const names = field === 'viewport' ? ['width', 'height'] : ['x', 'y'];
    const result: Record<string, number> = {};
    for (const name of names) {
      const number = source[name];
      if (typeof number !== 'number' || !Number.isSafeInteger(number) || Math.abs(number) > 10_000_000 || (field === 'viewport' && number < 1)) {
        throw new HttpError(400, 'INVALID_INPUT', '화면 크기·좌표를 확인해 주세요.');
      }
      result[name] = number;
    }
    environment[field] = result;
  }
  return { path, screenId: context.screen_id === undefined ? null : text(context.screen_id, '화면 ID', 120),
    appVersion: context.app_version === undefined ? null : text(context.app_version, '앱 버전', 120), environment, source: 'web' };
}

export function feedbackRouter(pool: Pool, maxProjectBytes: number, env: Readonly<Record<string, string | undefined>>) {
  const router = Router();
  const redactor = secretRedactor(env);
  router.post('/', async (req, res) => {
    const body = inputObject(req.body);
    const key = text(body.project_key, '프로젝트', 120);
    const project = await creationProject(pool, req, key);
    const kind = text(body.kind, '유형', 32);
    if (!FEEDBACK_KINDS.includes(kind as FeedbackKind)) throw new HttpError(400, 'INVALID_INPUT', '피드백 유형을 확인해 주세요.');
    const title = text(body.title, '제목', 160);
    const content = body.content as string;
    text(content, '본문', 10_000);
    const submissionId = uuid(body.client_submission_id, '제출 ID');
    const context = contextData(body.context, req, redactor.text);
    const scrub = context.source === 'native' ? redactor.text : (value: string) => value;
    const values = [project.id, req.actor!.userId, kind, scrub(title), scrub(content), context.path, context.screenId, context.appVersion, context.environment, submissionId, context.source];
    const result = await transaction(pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO feedback(project_id,requester_id,kind,title,content,page_path,screen_id,app_version,environment,client_submission_id,source)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT(project_id,requester_id,client_submission_id) WHERE client_submission_id IS NOT NULL DO NOTHING RETURNING id`,
        values
      );
      let id = inserted.rows[0]?.id;
      if (id) {
        await assertProjectStorage(client, project.id, 0, maxProjectBytes);
        await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'created',$3)", [id, req.actor!.userId, { status: 'received' }]);
      }
      else {
        const existing = await client.query(`SELECT id FROM feedback
          WHERE project_id=$1 AND requester_id=$2 AND client_submission_id=$10
          AND kind=$3 AND title=$4 AND content=$5 AND page_path IS NOT DISTINCT FROM $6
          AND screen_id IS NOT DISTINCT FROM $7 AND app_version IS NOT DISTINCT FROM $8
          AND (environment - 'browser') = ($9::jsonb - 'browser') AND source=$11`, values);
        if (!existing.rows.length) throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', '같은 제출 ID로 다른 내용을 접수할 수 없습니다.');
        id = existing.rows[0].id;
      }
      return { record: await feedbackForActor(client, req.actor!, id), created: Boolean(inserted.rowCount) };
    });
    res.status(result.created ? 201 : 200).json({ data: result.record });
  });

  router.get('/', async (req, res) => {
    const actor = req.actor!;
    const values: unknown[] = [];
    const conditions = [feedbackVisibility(actor, values)];
    const bind = (value: unknown) => { values.push(value); return `$${values.length}`; };
    if (req.query.project_key !== undefined) {
      const key = text(req.query.project_key, '프로젝트', 120);
      await creationProject(pool, req, key);
      conditions.push(`p.project_key=${bind(key)}`);
    }
    if (req.query.status !== undefined) {
      const status = text(req.query.status, '상태', 32);
      if (!FEEDBACK_STATUSES.includes(status as FeedbackStatus)) throw new HttpError(400, 'INVALID_INPUT', '상태를 확인해 주세요.');
      conditions.push(`f.status=${bind(status)}`);
    }
    if (req.query.kind !== undefined) {
      const kind = text(req.query.kind, '유형', 32);
      if (!FEEDBACK_KINDS.includes(kind as FeedbackKind)) throw new HttpError(400, 'INVALID_INPUT', '유형을 확인해 주세요.');
      conditions.push(`f.kind=${bind(kind)}`);
    }
    if (req.query.assignee_id !== undefined) {
      conditions.push(req.query.assignee_id === 'unassigned' ? 'f.assignee_id IS NULL' : `f.assignee_id=${bind(uuid(req.query.assignee_id, '담당자'))}`);
    }
    if (req.query.q !== undefined) {
      const q = text(req.query.q, '검색어', 160).replace(/[\\%_]/g, '\\$&');
      const parameter = bind(`%${q}%`);
      conditions.push(`(f.title ILIKE ${parameter} OR f.content ILIKE ${parameter})`);
    }
    const limit = queryInteger(req.query.limit, 20, 100);
    const page = queryInteger(req.query.page, 1, Number.MAX_SAFE_INTEGER);
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) throw new HttpError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.');
    const where = conditions.join(' AND ');
    const count = await pool.query(`SELECT count(*)::int AS total ${feedbackJoins} WHERE ${where}`, values);
    const rows = await pool.query(`SELECT ${feedbackColumns} ${feedbackJoins} WHERE ${where} ORDER BY f.created_at DESC,f.id DESC LIMIT ${bind(limit)} OFFSET ${bind(offset)}`, values);
    res.json({ data: { items: rows.rows, page, limit, total: count.rows[0].total } });
  });

  router.get('/:id', async (req, res) => {
    const record = await feedbackForActor(pool, req.actor!, uuid(req.params.id, '피드백 ID'));
    const assets = await pool.query(`SELECT id,original_filename,content_type,size_bytes::int,sha256,kind,visibility,created_at FROM feedback_assets
      WHERE feedback_id=$1${req.actor!.type === 'requester' ? " AND visibility='public'" : ''} ORDER BY created_at,id`, [record.id]);
    const snapshots = await pool.query(`SELECT id,target_selector,target_rect,capture_status,capture_note,captured_at,
      dom_object_key IS NOT NULL AS has_dom,static_html_object_key IS NOT NULL AS has_html,screenshot_object_key IS NOT NULL AS has_image
      FROM feedback_snapshots WHERE feedback_id=$1 ORDER BY captured_at,id`, [record.id]);
    res.json({ data: { ...record, assets: assets.rows, snapshots: snapshots.rows } });
  });

  router.patch('/:id', async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID');
    const body = inputObject(req.body);
    if (typeof body.expected_version !== 'number' || !Number.isSafeInteger(body.expected_version) || body.expected_version < 1) {
      throw new HttpError(400, 'INVALID_INPUT', 'expected_version을 확인해 주세요.');
    }
    const changesStatus = Object.hasOwn(body, 'status');
    const changesAssignee = Object.hasOwn(body, 'assignee_id');
    if (!changesStatus && !changesAssignee) throw new HttpError(400, 'INVALID_INPUT', '변경할 상태·담당자를 지정해 주세요.');
    const result = await transaction(pool, async (client) => {
      const current = await feedbackForActor(client, req.actor!, id, true);
      await projectAdmin(client, req, current.project_key);
      if (current.version !== body.expected_version) throw new HttpError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 저장됐습니다. 최신 내용을 다시 조회해 주세요.');
      const status = changesStatus ? text(body.status, '상태', 32) : current.status;
      if (!FEEDBACK_STATUSES.includes(status as FeedbackStatus) || (changesStatus && status === 're_requested')) throw new HttpError(400, 'INVALID_INPUT', '관리자 변경 상태를 확인해 주세요.');
      if (status !== current.status && !FEEDBACK_TRANSITIONS[current.status as FeedbackStatus].includes(status as FeedbackStatus)) throw new HttpError(400, 'INVALID_STATUS_TRANSITION', '허용된 처리 순서로 상태를 변경해 주세요.');
      const assignee = changesAssignee ? (body.assignee_id === null ? null : uuid(body.assignee_id, '담당자')) : current.assignee_id;
      if (assignee !== null) {
        const member = await client.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2', [current.project_id, assignee]);
        if (!member.rowCount) throw new HttpError(400, 'INVALID_INPUT', '같은 프로젝트 구성원만 담당자로 지정할 수 있습니다.');
      }
      if (status === current.status && assignee === current.assignee_id) return current;
      const updated = await client.query('UPDATE feedback SET status=$1,assignee_id=$2,version=version+1,updated_at=now() WHERE id=$3 AND version=$4', [status, assignee, id, body.expected_version]);
      if (updated.rowCount !== 1) throw new HttpError(409, 'VERSION_CONFLICT', '최신 내용을 다시 조회해 주세요.');
      if (status !== current.status) await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'status_changed',$3)", [id, req.actor!.userId, { from: current.status, to: status }]);
      if (assignee !== current.assignee_id) await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'assigned',$3)", [id, req.actor!.userId, { from: current.assignee_id, to: assignee }]);
      if (assignee !== current.assignee_id) await notifyAssigned(client, id, req.actor!.userId, assignee);
      return feedbackForActor(client, req.actor!, id);
    });
    res.json({ data: result });
  });
  return router;
}
