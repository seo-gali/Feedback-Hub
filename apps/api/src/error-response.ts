import type { ErrorRequestHandler } from 'express';
import { HttpError } from './http.js';

const parserErrors: Record<string, [number, string, string]> = {
  'entity.too.large': [413, 'TOO_LARGE', '요청이 너무 큽니다.'],
  'entity.parse.failed': [400, 'INVALID_JSON', 'JSON 형식을 확인해 주세요.'],
  'charset.unsupported': [415, 'UNSUPPORTED_ENCODING', 'UTF-8 형식으로 보내 주세요.'],
  'encoding.unsupported': [415, 'UNSUPPORTED_ENCODING', 'UTF-8 형식으로 보내 주세요.']
};
const unavailable = new Set(['57P01', '57P02', '57P03', '57014', '55P03', '25P03', '08006', '53300', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT']);

function describe(error: { type?: string; status?: number; code?: string; message?: string } | undefined): [number, string, string] {
  if (error instanceof HttpError) return [error.status, error.code, error.message];
  if (error?.type && Object.hasOwn(parserErrors, error.type)) return parserErrors[error.type];
  if (error?.status && error.status >= 400 && error.status < 500) return [400, 'INVALID_REQUEST', '요청 형식을 확인해 주세요.'];
  if (unavailable.has(error?.code ?? '') || /connection terminated|connection timeout|timeout exceeded when trying to connect/i.test(error?.message ?? '')) {
    return [503, 'DB_UNAVAILABLE', '요청이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.'];
  }
  return [500, 'INTERNAL_ERROR', '요청 처리에 실패했습니다.'];
}

export const errorResponse: ErrorRequestHandler = (error, _req, res, next) => {
  const [status, code, message] = describe(error);
  if (status >= 500) console.error('API_REQUEST_FAILED', res.get('X-Request-ID'), code);
  if (res.headersSent) return next(error);
  res.status(status).json({ error: { code, message } });
};
