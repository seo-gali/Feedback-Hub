import pg from 'pg';
import { assertRuntimeDatabaseRole } from '../src/db.js';
import { loadLocalEnv, readDatabaseUrl } from '../src/config.js';

loadLocalEnv();
const pool = new pg.Pool({ connectionString: readDatabaseUrl(process.env), connectionTimeoutMillis: 5000 });
try {
  const role = await assertRuntimeDatabaseRole(pool);
  console.log(JSON.stringify({ passed: true, ...role, valuesPrinted: false }));
} catch {
  console.error('DB 실행 계정의 접속·최소 권한 검증 실패');
  process.exitCode = 1;
} finally { await pool.end(); }
