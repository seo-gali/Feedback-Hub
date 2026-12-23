import type { Response } from 'express';
import { HttpError } from './http.js';

type Attempt = { ip: string; account: string; expires: number; failed: boolean };

export function loginLimit() {
  const attempts = new Set<Attempt>();
  return (ip: string, account: string, res: Response) => {
    const now = Date.now();
    let byIp = 0, byAccount = 0, firstExpiry = Infinity;
    for (const entry of attempts) {
      if (entry.expires <= now) { attempts.delete(entry); continue; }
      if (entry.ip === ip) byIp++;
      if (entry.account === account) byAccount++;
      if (entry.ip === ip || entry.account === account) firstExpiry = Math.min(firstExpiry, entry.expires);
    }
    if (byIp >= 20 || byAccount >= 20 || attempts.size >= 20 * 1024) {
      res.set('Retry-After', String(Number.isFinite(firstExpiry) ? Math.ceil((firstExpiry - now) / 1000) : 60));
      throw new HttpError(429, 'RATE_LIMITED', '로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.');
    }
    const ticket = { ip, account, expires: now + 15 * 60_000, failed: false };
    attempts.add(ticket);
    return (outcome: 'success' | 'failure' | 'error') => {
      if (outcome === 'failure') { ticket.failed = true; return; }
      attempts.delete(ticket);
      if (outcome === 'success') {
        for (const entry of attempts) if (entry.failed && entry.account === account) attempts.delete(entry);
      }
    };
  };
}
