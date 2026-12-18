import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { argon2id, hash } from 'argon2';
import { transaction } from './db.js';
import { HttpError, text } from './http.js';

export function readBootstrapEnvironment(env: Readonly<Record<string, string | undefined>>) {
  const loginName = env.ADMIN_ID?.trim();
  const password = env.ADMIN_PW;
  if (!loginName && !password) return null;
  if (!loginName || !password) {
    throw new HttpError(400, 'INVALID_INPUT', 'ADMIN_ID와 ADMIN_PW를 함께 설정해 주세요.');
  }
  return { loginName, displayName: loginName, password };
}

export async function bootstrapAdmin(pool: Pool, input: { loginName: string; displayName: string; password: string }) {
  const loginName = text(input.loginName, '로그인 이름', 120).toLowerCase();
  const displayName = text(input.displayName, '표시 이름', 120);
  if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) {
    throw new HttpError(400, 'INVALID_INPUT', '비밀번호는 12~128자여야 합니다.');
  }
  const passwordHash = await hash(input.password, { type: argon2id });
  return transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['feedback-hub-initial-admin']);
    const existing = await client.query('SELECT 1 FROM local_credentials LIMIT 1');
    if (existing.rowCount) throw new HttpError(409, 'ALREADY_INITIALIZED', '최초 관리자 생성은 이미 완료됐습니다.');
    const { rows: users } = await client.query(
      'INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id,display_name',
      [`local:${randomUUID()}`, displayName]
    );
    const user = users[0];
    await client.query('INSERT INTO local_credentials(user_id,login_name,password_hash) VALUES($1,$2,$3)', [user.id, loginName, passwordHash]);
    await client.query(`INSERT INTO projects(project_key,name) VALUES('boiler-ops-agent','BoilerOps Agent') ON CONFLICT(project_key) DO NOTHING`);
    const { rows: projects } = await client.query("SELECT id FROM projects WHERE project_key='boiler-ops-agent'");
    const projectId = projects[0].id;
    await client.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'admin')", [projectId, user.id]);
    await client.query(
      `INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name)
       VALUES($1,'boiler-ops-agent','boiler-ops-agent','feedback-hub','FEEDBACK_INTEGRATION_SECRET_BOILEROPS')
       ON CONFLICT DO NOTHING`, [projectId]
    );
    return { id: user.id, display_name: user.display_name, project_key: 'boiler-ops-agent' };
  });
}
