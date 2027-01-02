import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { pipeline } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import pg from 'pg';

const waiting = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EHOSTUNREACH', '57P03']);
const path = (value) => fileURLToPath(new URL(`../${value}`, import.meta.url));

process.loadEnvFile(path('.env'));
const database = new URL(process.env.DATABASE_URL);
database.host = 'postgres:5432';
process.env.DATABASE_URL = database.href;

const admin = express().disable('x-powered-by');
admin.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
  next();
});
admin.use(express.static(path('apps/admin/dist')));
const adminServer = admin.listen(5174, '0.0.0.0');
await once(adminServer, 'listening');
console.log('관리 화면: http://127.0.0.1:5174');

for (let announced = false; ;) {
  const client = new pg.Client({ connectionString: database.href, connectionTimeoutMillis: 3000 });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.end();
    break;
  } catch (error) {
    await client.end().catch(() => {});
    if (!waiting.has(error.code) && !/timeout/i.test(error.message)) throw error;
    if (!announced) console.log('DB 컨테이너가 켜지기를 기다립니다.');
    announced = true;
    await delay(1000);
  }
}

await import('../apps/api/dist/index.js');
const apiServer = createServer((client) => {
  const upstream = connect(4000, '127.0.0.1');
  pipeline(client, upstream, () => {});
  pipeline(upstream, client, () => {});
}).listen(8000, '0.0.0.0');

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  apiServer.close();
  adminServer.close();
  adminServer.closeIdleConnections();
});
