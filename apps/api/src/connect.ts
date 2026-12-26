import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import type { Pool } from 'pg';
import { transaction } from './db.js';
import { text } from './http.js';

const readEnv = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : '';

function writeEnv(path: string, values: Record<string, string>) {
  let content = readEnv(path);
  const line = content.includes('\r\n') ? '\r\n' : '\n';
  for (const [name, value] of Object.entries(values)) {
    const pattern = new RegExp(`^${name}=.*$`, 'm');
    if (pattern.test(content)) content = content.replace(pattern, () => `${name}=${value}`);
    else content += `${content && !content.endsWith('\n') ? line : ''}${name}=${value}${line}`;
  }
  writeFileSync(path, content);
}

export async function connectProject(pool: Pool, input: { key: string; name: string; target: string; hubEnv: string; admin?: string }) {
  const key = text(input.key, '프로젝트 키', 120), name = text(input.name, '표시 이름', 160), targetEnv = join(resolve(input.target), '.env');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) throw new Error('프로젝트 키는 영문 소문자, 숫자, 하이픈으로 입력해 주세요.');
  try { execFileSync('git', ['check-ignore', '-q', '.env'], { cwd: resolve(input.target), stdio: 'ignore', windowsHide: true }); }
  catch { throw new Error('대상 프로젝트의 .env가 Git에서 제외되지 않았습니다. .gitignore에 .env를 추가한 뒤 다시 실행해 주세요.'); }

  const { created, secretName } = await transaction(pool, async (client) => {
    let project = (await client.query('SELECT id FROM projects WHERE project_key=$1', [key])).rows[0];
    const created = !project;
    if (!project) {
      const { rows: admins } = await client.query(`SELECT DISTINCT u.id FROM users u JOIN local_credentials c ON c.user_id=u.id JOIN project_members m ON m.user_id=u.id
        WHERE m.role='admin' AND c.disabled_at IS NULL AND ($1::text IS NULL OR c.login_name=$1)`, [input.admin?.trim().toLowerCase() ?? null]);
      if (admins.length !== 1) throw new Error(admins.length ? '관리자가 여러 명입니다. --admin <로그인 이름>으로 지정해 주세요.' : '프로젝트를 등록할 관리자를 찾을 수 없습니다.');
      const profile = { name, description: '', project_type: 'web', technology_stack: [], repository_url: null, workspaces: [], ai_tools: [] };
      project = (await client.query('SELECT register_project($1,$2,$3) AS id', [admins[0].id, key, profile])).rows[0];
    }
    await client.query(`INSERT INTO project_integrations(project_id,provider_key,issuer,audience,secret_env_name) VALUES($1,$2,$2,'feedback-hub',$3) ON CONFLICT DO NOTHING`,
      [project.id, key, `FEEDBACK_INTEGRATION_SECRET_${key.toUpperCase().replaceAll('-', '_')}`]);
    const { rows } = await client.query('SELECT secret_env_name,enabled,audience FROM project_integrations WHERE project_id=$1 AND issuer=$2', [project.id, key]);
    if (!rows[0]?.enabled || rows[0].audience !== 'feedback-hub') throw new Error('기존 연동 설정이 꺼져 있거나 다릅니다. Hub의 연동 설정을 확인해 주세요.');
    return { created, secretName: rows[0].secret_env_name as string };
  });

  const hub = parseEnv(readEnv(input.hubEnv)), saved = hub[secretName];
  const reused = Boolean(saved && Buffer.byteLength(saved) >= 32 && !saved.startsWith('REPLACE_'));
  const secret = reused ? saved! : randomBytes(48).toString('hex');
  if (!reused) writeEnv(input.hubEnv, { [secretName]: secret });
  writeEnv(targetEnv, { FEEDBACK_HUB_URL: `http://127.0.0.1:${hub.API_PORT ?? 4000}`, FEEDBACK_HUB_PROJECT: key, FEEDBACK_HUB_SECRET: secret });
  return { created, secretName, reused };
}
