import { Router } from 'express';
import type { Pool } from 'pg';
import { PROJECT_TYPES, type ProjectProfile, type ProjectType } from '@feedback-hub/contracts';
import { hash, argon2id } from 'argon2';
import { projectAdmin, projectMembership, sessionActor } from './auth.js';
import { auditedTransaction } from './db.js';
import { HttpError, expectedVersion, inputObject, text } from './http.js';
import { secretRedactor } from './redaction.js';

const invalid = (field: string) => new HttpError(400, 'INVALID_INPUT', `${field} 입력을 확인해 주세요.`);
const forbidden = () => new HttpError(403, 'FORBIDDEN', '프로젝트 관리자 권한이 필요합니다.');

function onlyFields(value: unknown, fields: readonly string[]) {
  const data = inputObject(value);
  if (Object.keys(data).some((key) => !fields.includes(key))) throw invalid('허용된 항목');
  return data;
}

export async function listMemberProjects(pool: Pool, userId: string) {
  const { rows } = await pool.query(
    `SELECT p.id,p.project_key,p.name,m.role FROM projects p JOIN project_members m ON m.project_id=p.id
     WHERE m.user_id=$1 ORDER BY p.project_key`, [userId]
  );
  return rows;
}

export function projectRouter(pool: Pool, env: Readonly<Record<string, string | undefined>>) {
  const router = Router(), redactor = secretRedactor(env);
  function label(value: unknown, field: string, max: number) {
    const result = text(value, field, max);
    if (/[\x00-\x1f\x7f]/.test(result) || redactor.known(result) !== result) throw invalid(field);
    return result;
  }

  function directory(value: unknown) {
    const result = label(value, '작업 디렉터리', 1024);
    if (!/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(result) || result.includes('://')) throw invalid('작업 디렉터리');
    return result;
  }

  function repository(value: unknown) {
    if (value == null || value === '') return null;
    const address = label(value, 'Git 주소', 512);
    if (/^git@[A-Za-z0-9.-]+:[A-Za-z0-9_./-]+$/.test(address)) return address;
    try {
      const url = new URL(address);
      if (/\s|\\|[?#]/.test(address) || !url.hostname || url.password || url.pathname.length < 2 ||
          !((url.protocol === 'https:' && !url.username) || (url.protocol === 'ssh:' && ['', 'git'].includes(url.username)))) throw invalid('Git 주소');
    } catch { throw invalid('Git 주소'); }
    return address;
  }

  function tags(value: unknown, field: string) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 20) throw invalid(field);
    return [...new Set(value.map((entry) => label(entry, field, 80)))];
  }

  function profile(data: Record<string, unknown>): ProjectProfile {
    const type = data.project_type as ProjectType;
    if (!PROJECT_TYPES.includes(type)) throw invalid('프로젝트 유형');
    const workspaces = data.workspaces ?? [];
    if (!Array.isArray(workspaces) || workspaces.length > 20) throw invalid('개발 환경');
    const description = data.description ?? '';
    const summary = description === '' ? '' : text(description, '설명', 2000);
    if (redactor.known(summary) !== summary) throw invalid('설명');
    return {
      name: label(data.name, '프로젝트명', 160), description: summary, project_type: type,
      technology_stack: tags(data.technology_stack, '기술 스택'), repository_url: repository(data.repository_url),
      workspaces: workspaces.map((value) => {
        const workspace = onlyFields(value, ['computer', 'directory']);
        return { computer: label(workspace.computer, '개발 PC', 120), directory: directory(workspace.directory) };
      }),
      ai_tools: tags(data.ai_tools, 'AI 개발 도구')
    };
  }

  router.post('/:key/members', async (req, res) => {
    const actor = sessionActor(req);
    const project = await projectAdmin(pool, req, text(req.params.key, '프로젝트', 120));
    const body = onlyFields(req.body, ['login_name', 'display_name', 'password']);
    const login = label(body.login_name, '로그인 이름', 120).toLowerCase();
    let name = null, credential = null;
    if (body.password !== undefined || body.display_name !== undefined) {
      name = label(body.display_name, '표시 이름', 120);
      if (typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 128) throw invalid('비밀번호(12~128자)');
      credential = await hash(body.password, { type: argon2id });
    }
    const conflict = () => new HttpError(409, 'MEMBER_CONFLICT', '로그인 이름, 계정 상태와 기존 프로젝트 소속을 확인해 주세요.');
    try {
      const result = await auditedTransaction(pool, actor.userId, (client) =>
        client.query('SELECT public.add_project_member($1,$2,$3,$4,$5) AS added', [actor.userId, project.id, login, name, credential]));
      if (!result.rows[0].added) throw conflict();
      res.status(201).json({ data: { added: true } });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict();
      if ((error as { code?: string }).code === 'FH403') throw forbidden();
      throw error;
    }
  });

  router.get('/:key/members', async (req, res) => {
    const key = text(req.params.key, '프로젝트', 120);
    const project = await projectMembership(pool, req, key);
    const { rows } = await pool.query(
      `SELECT u.id,u.display_name,m.role FROM project_members m JOIN users u ON u.id=m.user_id
       WHERE m.project_id=$1 ORDER BY u.display_name,u.id`, [project.id]
    );
    res.json({ data: rows });
  });

  router.get('/', async (req, res) => {
    if (req.query.view === undefined && req.query.q === undefined) {
      res.json({ data: await listMemberProjects(pool, sessionActor(req).userId) });
      return;
    }
    if (req.query.view !== undefined && req.query.view !== 'dashboard') throw invalid('프로젝트 조회 방식');
    const actor = sessionActor(req);
    const search = req.query.q === undefined ? '' : text(req.query.q, '검색어', 160);
    const result = await pool.query(`SELECT p.id,p.project_key,p.name,p.description,p.project_type,p.technology_stack,
      p.repository_url,p.workspaces,p.ai_tools,p.profile_version,m.role,
      COALESCE(fc.counts,'{}'::jsonb) AS feedback_counts,
      (SELECT activity_at FROM development_sessions WHERE project_id=p.id ORDER BY activity_at DESC LIMIT 1) AS latest_activity_at
      FROM projects p JOIN project_members m ON m.project_id=p.id AND m.user_id=$1
      LEFT JOIN LATERAL (SELECT jsonb_object_agg(status,total) AS counts FROM
        (SELECT status,count(*)::int AS total FROM feedback WHERE project_id=p.id GROUP BY status) totals) fc ON true
      WHERE ($2='' OR concat_ws(' ',p.project_key,p.name,p.description,p.project_type,p.technology_stack,p.repository_url,
        p.workspaces,p.ai_tools) ILIKE $3)
      ORDER BY p.name,p.project_key`, [actor.userId, search, `%${search.replace(/[\\%_]/g, '\\$&')}%`]);
    res.json({ data: result.rows });
  });

  router.post('/', async (req, res) => {
    const actor = sessionActor(req), body = inputObject(req.body);
    const key = label(body.project_key, '프로젝트 키', 120);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) throw invalid('프로젝트 키');
    const metadata = profile(body);
    let id: string | null;
    try {
      const { rows } = await auditedTransaction(pool, actor.userId, (client) =>
        client.query('SELECT public.register_project($1,$2,$3) AS id', [actor.userId, key, metadata]));
      id = rows[0].id;
    } catch (error) {
      if ((error as { code?: string })?.code === 'FH403') throw forbidden();
      throw error;
    }
    if (!id) throw new HttpError(409, 'PROJECT_KEY_CONFLICT', '프로젝트 키를 사용할 수 없습니다.');
    res.status(201).json({ data: { id, project_key: key, role: 'admin', profile_version: 1, ...metadata } });
  });

  router.patch('/:key', async (req, res) => {
    const actor = sessionActor(req), key = text(req.params.key, '프로젝트', 120);
    const project = await projectAdmin(pool, req, key);
    const body = inputObject(req.body), version = expectedVersion(body.expected_version);
    const data = profile(body);
    const { rows } = await auditedTransaction(pool, actor.userId, (client) => client.query(`UPDATE projects p SET name=$4,description=$5,project_type=$6,technology_stack=$7,
      repository_url=$8,workspaces=$9,ai_tools=$10,profile_version=p.profile_version+1
      FROM project_members m WHERE p.id=$1 AND p.profile_version=$2 AND m.project_id=p.id AND m.user_id=$3 AND m.role='admin'
      RETURNING p.profile_version`, [project.id, version, actor.userId, data.name, data.description, data.project_type,
      JSON.stringify(data.technology_stack), data.repository_url, JSON.stringify(data.workspaces), JSON.stringify(data.ai_tools)]));
    if (!rows[0]) throw new HttpError(409, 'VERSION_CONFLICT', '프로필을 다시 조회해 주세요.');
    res.json({ data: { id: project.id, project_key: key, role: project.role, ...rows[0], ...data } });
  });

  router.get('/:key/development-sessions', async (req, res) => {
    const project = await projectMembership(pool, req, text(req.params.key, '프로젝트', 120));
    const { rows } = await pool.query(`SELECT tool,session_id,model,working_directory,activity_at FROM development_sessions
      WHERE project_id=$1 ORDER BY activity_at DESC,tool,session_id,reporter_id LIMIT 20`, [project.id]);
    res.json({ data: rows });
  });

  router.post('/:key/development-sessions', async (req, res) => {
    const actor = sessionActor(req);
    const project = await projectMembership(pool, req, text(req.params.key, '프로젝트', 120));
    const data = onlyFields(req.body, ['tool', 'session_id', 'model', 'working_directory', 'activity_at']);
    const tool = label(data.tool, '도구명', 80), id = label(data.session_id, '세션 ID', 256);
    if (!/^[\w.:-]+$/.test(id)) throw invalid('세션 ID');
    const model = data.model == null ? null : label(data.model, '모델명', 120);
    const timestamp = label(data.activity_at, '활동 시각', 32);
    const time = new Date(timestamp);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(timestamp) || !Number.isFinite(time.valueOf()) ||
        time.toISOString() !== timestamp || time.valueOf() > Date.now() || time.getUTCFullYear() < 1) throw invalid('활동 시각');
    const { rows } = await pool.query(`INSERT INTO development_sessions AS s(project_id,reporter_id,tool,session_id,model,working_directory,activity_at)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(project_id,reporter_id,tool,session_id) DO UPDATE SET
      model=COALESCE(EXCLUDED.model,s.model),working_directory=EXCLUDED.working_directory,activity_at=EXCLUDED.activity_at
      WHERE EXCLUDED.activity_at > s.activity_at OR (EXCLUDED.activity_at=s.activity_at AND s.model IS NULL AND EXCLUDED.model IS NOT NULL)
      RETURNING tool,session_id,model,working_directory,activity_at`, [project.id, actor.userId, tool, id, model, directory(data.working_directory), timestamp]);
    const session = rows[0] ?? (await pool.query(`SELECT tool,session_id,model,working_directory,activity_at FROM development_sessions
      WHERE project_id=$1 AND reporter_id=$2 AND tool=$3 AND session_id=$4`, [project.id, actor.userId, tool, id])).rows[0];
    res.json({ data: session });
  });
  return router;
}
