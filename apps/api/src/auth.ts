import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { decodeJwt, jwtVerify } from 'jose';
import { transaction } from './db.js';
import { HttpError } from './http.js';

export const SESSION_COOKIE = 'feedback_hub_session';
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const csrfToken = (token: string) => createHmac('sha256', token).update('feedback-hub-csrf-v1').digest('hex');

export type Actor =
  | { type: 'session'; userId: string; displayName: string; token: string }
  | { type: 'requester'; userId: string; displayName: string; projectId: string };

declare global {
  namespace Express {
    interface Request { actor?: Actor }
  }
}

const unauthorized = () => new HttpError(401, 'UNAUTHENTICATED', '인증이 필요하거나 만료되었습니다.');

export function checkOrigin(req: Request, allowedOrigins: readonly string[]) {
  if (!req.headers.origin || !allowedOrigins.includes(req.headers.origin)) {
    throw new HttpError(403, 'INVALID_ORIGIN', '허용되지 않은 요청 출처입니다.');
  }
}

export function sessionActor(req: Request): Extract<Actor, { type: 'session' }> {
  if (req.actor?.type !== 'session') throw new HttpError(403, 'FORBIDDEN', 'Hub 로그인이 필요합니다.');
  return req.actor;
}

export function checkCsrf(req: Request, actor: Extract<Actor, { type: 'session' }>) {
  const actual = req.get('X-CSRF-Token');
  if (!actual || !/^[0-9a-f]{64}$/.test(actual) ||
      !timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(csrfToken(actor.token), 'hex'))) {
    throw new HttpError(403, 'INVALID_CSRF', '요청 검증에 실패했습니다. 화면을 새로고침해 주세요.');
  }
}

async function requesterIdentity(pool: Pool, provider: string, subject: string): Promise<{ id: string; display_name: string }> {
  const find = async (database: Pick<Pool, 'query'>) => (await database.query(
    `SELECT u.id,u.display_name FROM user_identities i JOIN users u ON u.id=i.user_id
     WHERE i.provider=$1 AND i.external_subject=$2`, [provider, subject]
  )).rows[0];
  return await find(pool) ?? transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify([provider, subject])]);
    const existing = await find(client);
    if (existing) return existing;
    const { rows } = await client.query('INSERT INTO users(external_subject,display_name) VALUES($1,$2) RETURNING id,display_name', [`${provider}:${subject}`, '의뢰자']);
    await client.query('INSERT INTO user_identities(provider,external_subject,user_id) VALUES($1,$2,$3)', [provider, subject, rows[0].id]);
    return rows[0];
  });
}

export async function authenticate(req: Request, pool: Pool, env: Readonly<Record<string, string | undefined>>): Promise<Actor> {
  if (req.headers.authorization !== undefined) {
    const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(req.headers.authorization);
    if (!match || match[1].length > 8192) throw unauthorized();
    const token = match[1];
    let untrusted;
    try { untrusted = decodeJwt(token); } catch { throw unauthorized(); }
    if (typeof untrusted.project_key !== 'string' || untrusted.project_key.length > 120 ||
        typeof untrusted.iss !== 'string' || untrusted.iss.length > 200) throw unauthorized();
    const { rows: integrations } = await pool.query(
      `SELECT i.project_id, i.provider_key, i.issuer, i.audience, i.secret_env_name
       FROM project_integrations i JOIN projects p ON p.id=i.project_id
       WHERE p.project_key=$1 AND i.issuer=$2 AND i.enabled=true`,
      [untrusted.project_key, untrusted.iss]
    );
    const integration = integrations[0];
    if (!integration || !/^FEEDBACK_INTEGRATION_SECRET_[A-Z0-9_]+$/.test(integration.secret_env_name)) throw unauthorized();
    const secret = env[integration.secret_env_name];
    if (!secret || Buffer.byteLength(secret) < 32) throw unauthorized();
    let claims;
    try {
      ({ payload: claims } = await jwtVerify(token, new TextEncoder().encode(secret), {
        algorithms: ['HS256'], issuer: integration.issuer, audience: integration.audience,
        requiredClaims: ['iss', 'aud', 'sub', 'iat', 'exp', 'project_key']
      }));
    } catch { throw unauthorized(); }
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 256 || !claims.sub.isWellFormed() ||
        !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
        claims.iat! > now || claims.exp! <= claims.iat! || claims.exp! - claims.iat! > 300 ||
        claims.project_key !== untrusted.project_key) throw unauthorized();

    const user = await requesterIdentity(pool, integration.provider_key, claims.sub);
    return { type: 'requester', userId: user.id, displayName: user.display_name, projectId: integration.project_id };
  }

  const cookies = (req.headers.cookie ?? '').split(';').map((part) => part.trim())
    .filter((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (cookies.length !== 1) throw unauthorized();
  const token = cookies[0].slice(SESSION_COOKIE.length + 1);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw unauthorized();
  const { rows } = await pool.query(
    `SELECT u.id,u.display_name FROM admin_sessions s JOIN users u ON u.id=s.user_id
     JOIN local_credentials c ON c.user_id=u.id
     WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND c.disabled_at IS NULL`, [digest(token)]
  );
  if (!rows[0]) throw unauthorized();
  return { type: 'session', userId: rows[0].id, displayName: rows[0].display_name, token };
}

export async function projectMembership(pool: Pick<Pool, 'query'>, req: Request, projectKey: string) {
  const actor = sessionActor(req);
  const { rows } = await pool.query(
    `SELECT p.id,p.project_key,p.name,m.role FROM projects p
     JOIN project_members m ON m.project_id=p.id WHERE p.project_key=$1 AND m.user_id=$2`, [projectKey, actor.userId]
  );
  if (!rows[0]) throw new HttpError(403, 'FORBIDDEN', '프로젝트 접근 권한이 없습니다.');
  return rows[0];
}

export async function projectAdmin(pool: Pick<Pool, 'query'>, req: Request, projectKey: string) {
  const membership = await projectMembership(pool, req, projectKey);
  if (membership.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', '프로젝트 관리자 권한이 필요합니다.');
  return membership;
}
