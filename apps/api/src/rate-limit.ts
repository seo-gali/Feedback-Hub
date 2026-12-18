import type { Request, RequestHandler } from 'express';
import { HttpError } from './http.js';

export function requestRateLimit(max: number, windowMs: number, key: (req: Request) => string[]): RequestHandler {
  const entries = new Map<string, { count: number; expires: number }>();
  return (req, res, next) => {
    const now = performance.now(), ids = [...new Set(key(req))];
    if (entries.size + ids.length > 1024) for (const [name, value] of entries) if (value.expires <= now) entries.delete(name);
    const blocked = ids.map(id => entries.get(id)).filter(entry => entry && entry.expires > now && entry.count >= max);
    const saturated = entries.size + ids.filter(id => !entries.has(id)).length > 1024;
    if (blocked.length || saturated) {
      const expires = blocked.length ? Math.max(...blocked.map(entry => entry!.expires)) : entries.size ? Math.min(...[...entries.values()].map(entry => entry.expires)) : now + windowMs;
      res.set('Retry-After', String(Math.max(1, Math.ceil((expires - now) / 1000))));
      return next(new HttpError(429, 'RATE_LIMITED', '요청이 많습니다. 잠시 후 다시 시도해 주세요.'));
    }
    for (const id of ids) {
      let entry = entries.get(id);
      if (!entry || entry.expires <= now) { entry = { count: 0, expires: now + windowMs }; entries.set(id, entry); }
      entry.count++;
    }
    next();
  };
}
