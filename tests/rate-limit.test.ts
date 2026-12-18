import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import express from 'express';
import { readOperationalLimits } from '../apps/api/src/config.js';
import { requestRateLimit } from '../apps/api/src/rate-limit.js';
import { operationalTestEnv } from './helpers/operational-env.js';

test('운영 한도는 기본값 없이 필수 양의 정수만 허용', () => {
  assert.equal(readOperationalLimits(operationalTestEnv).projectStorageBytes, 1048576);
  for (const name of Object.keys(operationalTestEnv)) {
    for (const value of [undefined, '', '0', '-1', '1.5', '1e3', 'Infinity', '9007199254740992', 'secret-canary']) {
      assert.throws(() => readOperationalLimits({ ...operationalTestEnv, [name]: value }), error => {
        assert.ok(error instanceof Error && error.message.includes(name) && !error.message.includes('secret-canary'));
        return true;
      });
    }
  }
});

test('요청 한도와 만료 복구·활성 키 추방을 통한 우회 거부', async t => {
  const app = express();
  app.use('/window', requestRateLimit(2, 200, () => ['same-client']));
  app.use('/capacity', requestRateLimit(1, 60_000, req => [String(req.query.key)]));
  app.use('/overscoped', requestRateLimit(1, 60_000, () => Array.from({ length: 1025 }, (_, index) => String(index))));
  app.use((_req, res) => res.json({ ok: true }));
  app.use((error: { status: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(error.status).json({ limited: true }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  for (let index = 0; index < 2; index++) assert.equal((await fetch(base + '/window')).status, 200);
  const limited = await fetch(base + '/window');
  assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  await setTimeout(220);
  assert.equal((await fetch(base + '/window')).status, 200);
  for (let index = 0; index < 1024; index++) assert.equal((await fetch(base + '/capacity?key=' + index)).status, 200);
  assert.equal((await fetch(base + '/capacity?key=new')).status, 429);
  assert.equal((await fetch(base + '/capacity?key=0')).status, 429);
  const oversized = await fetch(base + '/overscoped');
  assert.equal(oversized.status, 429);
  assert.ok(Number(oversized.headers.get('retry-after')) >= 1 && Number(oversized.headers.get('retry-after')) <= 60);
});
