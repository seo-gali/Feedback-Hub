import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { isolatedApi } from './helpers/isolated-api.js';

test('작업 6 실제 댓글·멘션·공개 범위 API', async (t) => {
  const f = await isolatedApi(t);
  const auth = { Authorization: `Bearer ${await f.bearer()}` };
  const other = { Authorization: `Bearer ${await f.bearer(f.a, { sub: 'other-requester' })}` };
  const adminSession = await f.login(), memberSession = await f.login(f.member), outsiderSession = await f.login(f.outsider);
  const admin = { Cookie: adminSession.cookie, Origin: f.origin, 'X-CSRF-Token': adminSession.csrf };
  const member = { Cookie: memberSession.cookie, Origin: f.origin, 'X-CSRF-Token': memberSession.csrf };
  const created = await f.request('/feedback', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_key: f.a.key, kind: 'bug', title: 'comments test', content: 'test-only', context: { path: '/comments' }, client_submission_id: randomUUID() }) });
  assert.equal(created.response.status, 201);
  const record = created.body.data, path = `/feedback/${record.id}/comments`;
  const post = (body: unknown, headers: Record<string, string> = auth) => f.request(path, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const commentCount = async () => (await f.client.query('SELECT count(*)::int AS total FROM feedback_comments WHERE feedback_id=$1', [record.id])).rows[0].total;

  await t.test('실제 인증 작성자 결정과 문자열 멘션 무효·공개 댓글 보존', async () => {
    const content = '  @outsider plain text\n<script>literal</script>  ';
    const result = await post({ content, author_id: f.admin.id, role: 'admin', mentioned_user_ids: [] });
    assert.equal(result.response.status, 201); assert.equal(result.body.data.author_id, record.requester_id);
    assert.equal(result.body.data.author_kind, 'requester'); assert.equal(result.body.data.content, content);
    assert.deepEqual(result.body.data.mentions, []);
    assert.equal((await f.client.query('SELECT count(*)::int AS total FROM feedback_mentions m JOIN feedback_comments c ON c.id=m.comment_id WHERE c.feedback_id=$1', [record.id])).rows[0].total, 0);
  });

  await t.test('요청자 내부 작성/조회·타 사용자/프로젝트 접근 차단', async () => {
    assert.equal((await post({ content: 'denied', visibility: 'internal' })).response.status, 403);
    assert.equal((await post({ content: 'internal-canary', visibility: 'internal' }, member)).response.status, 201);
    const visible = await f.request(`${path}?visibility=internal&role=admin`, { headers: auth });
    assert.equal(visible.response.status, 200); assert.equal(visible.body.data.total, 1);
    assert.ok(!JSON.stringify(visible.body).includes('internal-canary'));
    assert.equal((await f.request(path, { headers: other })).response.status, 404);
    assert.equal((await f.request(path, { headers: { Cookie: outsiderSession.cookie } })).response.status, 404);
    assert.equal((await f.request(path)).response.status, 401);
    assert.equal((await post({ content: 'denied' }, other)).response.status, 404);
    const all = await f.request(path, { headers: member }); assert.equal(all.body.data.total, 2);
  });

  await t.test('프로젝트/공개 참여자 멘션 검증·중복 ID 정리와 원자성', async () => {
    const before = await commentCount();
    for (const ids of [[f.outsider.id], [randomUUID()], ['invalid']]) assert.equal((await post({ content: 'invalid mention', mentioned_user_ids: ids }, admin)).response.status, 400);
    assert.equal((await post({ content: 'not publicly visible', mentioned_user_ids: [f.member.id] })).response.status, 403);
    assert.equal(await commentCount(), before);
    const result = await post({ content: '@member explicit selection', mentioned_user_ids: [f.member.id, f.member.id] }, admin);
    assert.equal(result.response.status, 201); assert.equal(result.body.data.mentions.length, 1);
    assert.equal(result.body.data.mentions[0].user_id, f.member.id);
    assert.equal((await post({ content: 'publicly visible selected member', mentioned_user_ids: [f.member.id] })).response.status, 201);
  });

  await t.test('담당자 변경 뒤에도 작성자 ID/위치 구분 유지 및 시스템 이력', async () => {
    const before = await post({ content: 'member-history' }, member);
    assert.equal(before.response.status, 201);
    for (const [version, assignee] of [[1, f.member.id], [2, f.admin.id]] as const) {
      const result = await f.request(`/feedback/${record.id}`, { method: 'PATCH', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ expected_version: version, assignee_id: assignee, status: 'review' }) });
      assert.equal(result.response.status, 200);
    }
    const thread = await f.request(path, { headers: admin });
    const history = thread.body.data.items.find((comment: any) => comment.id === before.body.data.id);
    assert.equal(history.author_id, f.member.id); assert.equal(history.author_kind, 'member');
    assert.ok(thread.body.data.events.some((event: any) => event.event_type === 'created'));
    assert.equal(thread.body.data.events.filter((event: any) => event.event_type === 'assigned').length, 2);
    assert.ok(thread.body.data.events.some((event: any) => event.to_name === f.admin.displayName));
  });

  await t.test('댓글 한도·공개 범위·페이지 입력 거부 및 페이징', async () => {
    for (const body of [{ content: 'x'.repeat(5001) }, { content: '\u0000' }, { content: '  ' }, { content: 'x', visibility: 'unknown' }, { content: 'x', mentioned_user_ids: 'invalid' }, []]) assert.equal((await post(body, admin)).response.status, 400);
    assert.equal((await f.request(`${path}?limit=101`, { headers: admin })).response.status, 400);
    assert.equal((await f.request(`${path}?page=0`, { headers: admin })).response.status, 400);
    const first = await f.request(`${path}?limit=1&page=1`, { headers: admin });
    const second = await f.request(`${path}?limit=1&page=2`, { headers: admin });
    assert.equal(first.body.data.items.length, 1); assert.equal(second.body.data.items.length, 1);
    assert.notEqual(first.body.data.items[0].id, second.body.data.items[0].id);
    const latest = await f.request(`${path}?limit=1`, { headers: admin }); assert.equal(latest.body.data.page, latest.body.data.total);
  });
});
