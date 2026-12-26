import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Environment = Record<string, string | undefined>;

export function loadLocalEnv() {
  const path = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}

export function readOperationalLimits(env: Environment) {
  const positiveInteger = (name: string, max = Number.MAX_SAFE_INTEGER) => {
    const raw = env[name] ?? '';
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
      throw new Error(`${name}에 양의 정수 설정이 필요합니다.`);
    }
    return value;
  };
  return {
    ipWindowMs: positiveInteger('RATE_LIMIT_IP_WINDOW_SECONDS', Math.floor((Number.MAX_SAFE_INTEGER - Date.now()) / 1000)) * 1000,
    userWindowMs: positiveInteger('RATE_LIMIT_USER_WINDOW_SECONDS', Math.floor((Number.MAX_SAFE_INTEGER - Date.now()) / 1000)) * 1000,
    ipRequests: positiveInteger('RATE_LIMIT_IP_MAX'),
    userRequests: positiveInteger('RATE_LIMIT_USER_MAX'),
    projectStorageBytes: positiveInteger('PROJECT_STORAGE_LIMIT_BYTES')
  };
}

export function readDatabaseUrl(env: Environment): string {
  const value = env.DATABASE_URL?.trim();
  if (!value) throw new Error('DATABASE_URL 설정이 필요합니다.');
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
      throw new Error();
    }
  } catch {
    throw new Error('DATABASE_URL은 데이터베이스 이름이 있는 PostgreSQL URL이어야 합니다.');
  }
  return value;
}

export function readMaintenanceDatabaseUrl(env: Environment): string {
  if (!env.MAINTENANCE_DATABASE_URL?.trim()) throw new Error('MAINTENANCE_DATABASE_URL 설정이 필요합니다.');
  return readDatabaseUrl({ DATABASE_URL: env.MAINTENANCE_DATABASE_URL });
}

export function readApiConfig(env: Environment) {
  const host = env.API_HOST ?? '127.0.0.1';
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('로컬 API_HOST는 루프백 주소여야 합니다.');
  }

  const rawPort = env.API_PORT ?? '4000';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('API_PORT는 1~65535 사이의 정수여야 합니다.');
  }

  const allowedOrigins = (env.API_ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
  for (const origin of allowedOrigins) {
    try {
      const url = new URL(origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) throw new Error();
    } catch {
      throw new Error('API_ALLOWED_ORIGINS에는 경로·인증 정보 없는 HTTP 출처만 허용됩니다.');
    }
  }

  return { host, port, allowedOrigins, databaseUrl: readDatabaseUrl(env) };
}
