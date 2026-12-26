import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { digest } from './auth.js';

const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

export function clientAddress(secret: string | undefined) {
  if (secret && secret.length < 32) throw new Error('FEEDBACK_PROXY_SECRET 설정을 확인해 주세요.');
  const expected = secret ? Buffer.from(digest(secret)) : null;
  return (req: Request) => {
    const peer = req.socket.remoteAddress ?? 'local';
    const ip = req.get('X-Feedback-Client-IP'), key = req.get('X-Feedback-Proxy-Key');
    if (!expected || !ip || !key || !loopback.includes(peer) || !timingSafeEqual(Buffer.from(digest(key)), expected)) return peer;
    if (isIP(ip) === 4) return ip;
    if (isIP(ip) === 6 && !ip.includes('%')) return new URL(`http://[${ip}]`).hostname;
    return peer;
  };
}
