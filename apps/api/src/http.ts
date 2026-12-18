export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new HttpError(400, 'INVALID_INPUT', `${name} 입력을 확인해 주세요.`);
  }
  return value.trim();
}

export function uuid(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, 'INVALID_INPUT', `${name} 형식을 확인해 주세요.`);
  }
  return value.toLowerCase();
}

export function inputObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'INVALID_INPUT', '요청 객체를 확인해 주세요.');
  return value as Record<string, unknown>;
}

export function queryInteger(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > max) {
    throw new HttpError(400, 'INVALID_INPUT', '페이지·목록 개수를 확인해 주세요.');
  }
  return Number(value);
}
