import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import pg from 'pg';
import { bootstrapAdmin, readBootstrapEnvironment } from '../src/bootstrap.js';
import { readMaintenanceDatabaseUrl } from '../src/config.js';

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

let pool: pg.Pool | undefined;
let prompt: ReturnType<typeof createInterface> | undefined;
let hidden: Writable | undefined;
try {
  const loginName = process.argv[2];
  let input = loginName ? null : readBootstrapEnvironment(process.env);
  if (!input) {
    if (!process.stdin.isTTY) throw new Error('일반 터미널에서 실행해 비밀번호를 입력하거나 ADMIN_ID와 ADMIN_PW를 설정해 주세요.');
    if (!loginName) throw new Error('사용법: npm run admin:bootstrap -- <로그인 이름> [표시 이름] 또는 .env 설정 후 npm run admin:bootstrap');
    hidden = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    prompt = createInterface({ input: process.stdin, output: hidden, terminal: true });
    process.stdout.write('비밀번호 (12~128자): ');
    const password = await prompt.question('');
    process.stdout.write('\n비밀번호 확인: ');
    const confirmation = await prompt.question('');
    process.stdout.write('\n');
    if (password !== confirmation) throw new Error('비밀번호가 일치하지 않습니다.');
    input = { loginName, displayName: process.argv[3] ?? loginName, password };
  }
  pool = new pg.Pool({ connectionString: readMaintenanceDatabaseUrl(process.env) });
  await bootstrapAdmin(pool, input);
  console.log('최초 관리자 생성 완료');
} catch (error) {
  console.error(error instanceof Error ? error.message : '관리자 생성 실패');
  process.exitCode = 1;
} finally {
  prompt?.close();
  hidden?.end();
  await pool?.end();
}
