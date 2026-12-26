import type { Request } from 'express';
import { HttpError, inputObject, text } from './http.js';

export function contextData(value: unknown, req: Request, redact: (value: string) => string) {
  const context = inputObject(value);
  if (context.source === 'native') {
    const invalid = () => new HttpError(400, 'INVALID_INPUT', '네이티브 앱 버전·실행 환경을 확인해 주세요.');
    if (Object.keys(context).some((key) => !['source', 'app_version', 'environment'].includes(key))) throw invalid();
    const input = inputObject(context.environment);
    if (Object.keys(input).some((key) => !['os', 'architecture', 'runtime'].includes(key))) throw invalid();
    const environment = { os: redact(text(input.os, '운영체제', 120)),
      ...(input.architecture === undefined ? {} : { architecture: redact(text(input.architecture, '아키텍처', 80)) }),
      ...(input.runtime === undefined ? {} : { runtime: redact(text(input.runtime, '런타임', 120)) }) };
    return { path: null, screenId: null, appVersion: redact(text(context.app_version, '앱 버전', 120)), environment, source: 'native' };
  }
  if (context.source !== undefined && context.source !== 'web') throw new HttpError(400, 'INVALID_INPUT', '피드백 접수 출처를 확인해 주세요.');
  const rawPath = text(context.path, '화면 경로', 2000);
  const path = rawPath.split(/[?#]/, 1)[0];
  if (!path.startsWith('/') || path.startsWith('//') || /[\x00-\x1f\\]/.test(path)) throw new HttpError(400, 'INVALID_INPUT', '화면 경로를 확인해 주세요.');
  const environment: Record<string, unknown> = { browser: (req.get('user-agent') ?? '').slice(0, 512) };
  for (const field of ['viewport', 'scroll'] as const) {
    if (context[field] === undefined) continue;
    const source = inputObject(context[field]);
    const names = field === 'viewport' ? ['width', 'height'] : ['x', 'y'];
    const result: Record<string, number> = {};
    for (const name of names) {
      const number = source[name];
      if (typeof number !== 'number' || !Number.isSafeInteger(number) || Math.abs(number) > 10_000_000 || (field === 'viewport' && number < 1)) {
        throw new HttpError(400, 'INVALID_INPUT', '화면 크기·좌표를 확인해 주세요.');
      }
      result[name] = number;
    }
    environment[field] = result;
  }
  return { path, screenId: context.screen_id === undefined ? null : text(context.screen_id, '화면 ID', 120),
    appVersion: context.app_version === undefined ? null : text(context.app_version, '앱 버전', 120), environment, source: 'web' };
}
