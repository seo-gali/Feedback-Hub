import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { loadLocalEnv, readMaintenanceDatabaseUrl } from '../src/config.js';
import { connectProject } from '../src/connect.js';

loadLocalEnv();
let pool: pg.Pool | undefined;
try {
  const { values, positionals: [key, name, target] } = parseArgs({ allowPositionals: true, options: { admin: { type: 'string' } } });
  if (!key || !name || !target) throw new Error('사용법: pnpm project:connect <프로젝트 키> "<표시 이름>" "<프로젝트 절대 경로>" [--admin <로그인 이름>]');
  pool = new pg.Pool({ connectionString: readMaintenanceDatabaseUrl(process.env) });
  const result = await connectProject(pool, { key, name, target, admin: values.admin, hubEnv: fileURLToPath(new URL('../../../.env', import.meta.url)) });
  console.log(`${result.created ? '프로젝트 등록' : '기존 프로젝트 확인'}, 연동 인증 설정 완료 (${result.secretName})`);
  if (!result.reused) console.log('Hub API를 다시 시작해 주세요.');
} catch (error) {
  console.error(error instanceof Error ? error.message : '연동 등록 실패');
  process.exitCode = 1;
} finally { await pool?.end(); }
