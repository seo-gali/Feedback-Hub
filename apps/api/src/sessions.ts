import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import type { Pool } from 'pg';
import { argon2id, hash, verify } from 'argon2';
import { checkOrigin, csrfToken, digest, sessionActor, SESSION_COOKIE } from './auth.js';
import { HttpError, text } from './http.js';
import { loginLimit } from './login-limit.js';
import { listMemberProjects } from './projects.js';

const lifetimeMs = 8 * 60 * 60_000;

export function loginRouter(pool: Pool, options: { allowedOrigins: string[]; secureCookies: boolean }, address: (req: Request) => string) {
  const router = Router();
  const dummyHash = hash(randomBytes(32), { type: argon2id });
  const reserveLogin = loginLimit();
  router.post('/login', async (req, res) => {
    checkOrigin(req, options.allowedOrigins);
    const loginName = text(req.body?.login_name, '로그인 이름', 120).toLowerCase();
    const password = req.body?.password;
    if (typeof password !== 'string' || !password || password.length > 128) {
      throw new HttpError(400, 'INVALID_INPUT', '비밀번호 입력을 확인해 주세요.');
    }
    const finish = reserveLogin(address(req), loginName, res);
    let user;
    try {
      const { rows } = await pool.query(
        `SELECT u.id,u.display_name,c.password_hash,c.disabled_at FROM local_credentials c
         JOIN users u ON u.id=c.user_id WHERE c.login_name=$1`, [loginName]
      );
      user = rows[0];
      const valid = await verify(user?.password_hash ?? await dummyHash, password);
      if (!user || !valid || user.disabled_at) throw new HttpError(401, 'INVALID_CREDENTIALS', '로그인 정보가 올바르지 않습니다.');
    } catch (error) {
      finish(error instanceof HttpError && error.status === 401 ? 'failure' : 'error');
      throw error;
    }
    finish('success');
    const token = randomBytes(32).toString('base64url');
    await pool.query("INSERT INTO admin_sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '8 hours')", [user.id, digest(token)]);
    res.cookie(SESSION_COOKIE, token, { ...sessionCookie(options.secureCookies), maxAge: lifetimeMs });
    res.json({ data: await sessionView(pool, user.id, user.display_name, token) });
  });
  return router;
}

export function sessionRouter(pool: Pool, secureCookies: boolean) {
  const router = Router();
  router.get('/me', async (req, res) => {
    const actor = sessionActor(req);
    res.json({ data: await sessionView(pool, actor.userId, actor.displayName, actor.token) });
  });
  router.post('/logout', async (req, res) => {
    await pool.query('UPDATE admin_sessions SET revoked_at=now() WHERE token_hash=$1', [digest(sessionActor(req).token)]);
    res.clearCookie(SESSION_COOKIE, sessionCookie(secureCookies));
    res.json({ data: { logged_out: true } });
  });
  return router;
}

const sessionCookie = (secure: boolean) => ({ httpOnly: true, sameSite: 'lax' as const, secure, path: '/api/v1' });

async function sessionView(pool: Pool, id: string, displayName: string, token: string) {
  return { user: { id, display_name: displayName }, csrf_token: csrfToken(token), projects: await listMemberProjects(pool, id) };
}
