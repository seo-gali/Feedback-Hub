import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { isolatedApi } from './helpers/isolated-api.js';

test('작업 8 실제 상태 전이·재요청·이력 보존', async (t) => {
  const f = await isolatedApi(t);
  const requester = { Authorization: `Bearer ${await f.bearer()}` }, other = { Authorization: `Bearer ${await f.bearer(f.a, { sub: 'other' })}` };
  const a = await f.login(), m = await f.login(f.member);
  const admin = { Cookie: a.cookie, Origin: f.origin, 'X-CSRF-Token': a.csrf }, member = { Cookie: m.cookie, Origin: f.origin, 'X-CSRF-Token': m.csrf };
  const send = (path: string, body: unknown, headers: Record<string, string> = admin, method = 'POST') => f.request(path, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const create = async (headers: Record<string, string> = requester) => {
    const result = await send('/feedback', { project_key: f.a.key, kind: 'bug', title: 'workflow test', content: 'original-content', context: { path: '/workflow' }, client_submission_id: randomUUID() }, headers);
    assert.equal(result.response.status, 201); return result.body.data;
  };
  const record = await create();
  await t.test('접수→검토→진행→반영 및 잘못된 전이 거부', async () => {
    for (const status of ['progress', 'done']) assert.equal((await send(`/feedback/${record.id}`, { expected_version: 1, status }, admin, 'PATCH')).response.status, 400);
    for (const [expected_version, status] of [[1, 'review'], [2, 'progress'], [3, 'done']] as const) {
      const result = await send(`/feedback/${record.id}`, { expected_version, status, assignee_id: f.member.id }, admin, 'PATCH');
      assert.equal(result.response.status, 200); assert.equal(result.body.data.version, expected_version + 1); assert.equal(result.body.data.status, status);
    }
    assert.equal((await send(`/feedback/${record.id}`, { expected_version: 4, status: 'received' }, admin, 'PATCH')).response.status, 400);
  });
  await t.test('본인 재요청·이전 댓글/자산/수정 기록 보존과 담당자 알림', async () => {
    const comment = await send(`/feedback/${record.id}/comments`, { content: 'previous-public-comment' }, requester); assert.equal(comment.response.status, 201);
    const assetId = randomUUID(), evidenceId = randomUUID();
    await f.client.query(`INSERT INTO feedback_assets(id,feedback_id,uploaded_by,object_key,original_filename,content_type,size_bytes,sha256,kind)
      VALUES($1,$2,$3,$4,'prior-evidence','image/png',1,$5,'before')`, [assetId, record.id, f.admin.id, `${record.id}/${assetId}`, 'a'.repeat(64)]);
    await f.client.query("INSERT INTO feedback_evidence(id,feedback_id,author_id,root_cause,change_summary,verification) VALUES($1,$2,$3,'test-only fixture','prior-change','prior-manual-record')", [evidenceId, record.id, f.admin.id]);
    assert.equal((await send(`/feedback/${record.id}/re-request`, { expected_version: 4 }, member)).response.status, 403);
    assert.equal((await send(`/feedback/${record.id}/re-request`, { expected_version: 4 }, other)).response.status, 404);
    const result = await send(`/feedback/${record.id}/re-request`, { expected_version: 4, content: 'still-needs-work' }, requester);
    assert.equal(result.response.status, 200); assert.equal(result.body.data.status, 're_requested'); assert.equal(result.body.data.version, 5);
    assert.equal(result.body.data.content, 'original-content'); assert.equal(result.body.data.assignee_id, f.member.id);
    assert.equal((await f.client.query('SELECT content FROM feedback_comments WHERE id=$1', [comment.body.data.id])).rows[0].content, 'previous-public-comment');
    assert.equal((await f.client.query('SELECT id FROM feedback_assets WHERE id=$1', [assetId])).rowCount, 1);
    assert.equal((await f.client.query('SELECT change_summary FROM feedback_evidence WHERE id=$1', [evidenceId])).rows[0].change_summary, 'prior-change');
    const notices = (await f.client.query("SELECT recipient_id,comment_id FROM notifications WHERE feedback_id=$1 AND type='re_requested'", [record.id])).rows;
    assert.equal(notices.length, 1); assert.equal(notices[0].recipient_id, f.member.id); assert.ok(notices[0].comment_id);
  });
  await t.test('중복/오래된 version 거부 및 재요청→검토·보류→재요청', async () => {
    assert.equal((await send(`/feedback/${record.id}/re-request`, { expected_version: 4 }, requester)).response.status, 409);
    assert.equal((await send(`/feedback/${record.id}/re-request`, { expected_version: 5 }, requester)).response.status, 400);
    assert.equal((await send(`/feedback/${record.id}`, { expected_version: 5, status: 'progress' }, admin, 'PATCH')).response.status, 400);
    assert.equal((await send(`/feedback/${record.id}`, { expected_version: 5, status: 'review' }, admin, 'PATCH')).response.status, 200);
    assert.equal((await send(`/feedback/${record.id}`, { expected_version: 6, status: 'hold' }, admin, 'PATCH')).response.status, 200);
    assert.equal((await send(`/feedback/${record.id}/re-request`, { expected_version: 7 }, requester)).response.status, 200);
    assert.equal((await f.client.query("SELECT count(*)::int AS total FROM feedback_events WHERE feedback_id=$1 AND event_type='re_requested'", [record.id])).rows[0].total, 2);
  });
  await t.test('알림 장애 시 재요청 상태·본문·이력 원자적 롤백 및 미배정 관리자 전달', async () => {
    const unassigned = await create();
    assert.equal((await send(`/feedback/${unassigned.id}`, { expected_version: 1, status: 'hold' }, admin, 'PATCH')).response.status, 200);
    f.failNextNotification();
    assert.equal((await send(`/feedback/${unassigned.id}/re-request`, { expected_version: 2, content: 'rollback-reason' }, requester)).response.status, 500);
    const after = (await f.request(`/feedback/${unassigned.id}`, { headers: requester })).body.data;
    assert.equal(after.status, 'hold'); assert.equal(after.version, 2);
    assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_comments WHERE feedback_id=$1', [unassigned.id])).rows[0].total, 0);
    assert.equal((await send(`/feedback/${unassigned.id}/re-request`, { expected_version: 2 }, requester)).response.status, 200);
    const notices = (await f.client.query("SELECT recipient_id FROM notifications WHERE feedback_id=$1 AND type='re_requested'", [unassigned.id])).rows;
    assert.deepEqual(notices.map((row) => row.recipient_id), [f.admin.id]);
  });
  await t.test('Hub 계정 본인 재요청·자기 알림 제외·입력 검사', async () => {
    const local = await create(admin);
    assert.equal((await send(`/feedback/${local.id}`, { expected_version: 1, status: 'hold' }, admin, 'PATCH')).response.status, 200);
    for (const body of [{}, { expected_version: '2' }, { expected_version: 2, content: 'x'.repeat(5001) }]) assert.equal((await send(`/feedback/${local.id}/re-request`, body)).response.status, 400);
    assert.equal((await send(`/feedback/${local.id}/re-request`, { expected_version: 2 })).response.status, 200);
    assert.equal((await f.client.query("SELECT count(*)::int AS total FROM notifications WHERE feedback_id=$1 AND recipient_id=$2 AND type='re_requested'", [local.id, f.admin.id])).rows[0].total, 0);
  });
});
