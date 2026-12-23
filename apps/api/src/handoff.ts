import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import type { Pool } from 'pg';
import { sanitizeSnapshot, snapshotHtml } from '@feedback-hub/contracts';
import { sessionActor } from './auth.js';
import { feedbackForActor } from './feedback-access.js';
import { transaction } from './db.js';
import { privateStorageRoot, readStoredAsset } from './asset-storage.js';
import { secretRedactor } from './redaction.js';
import { createZip, type ZipEntry } from './zip.js';
import { HttpError, inputObject, text, uuid } from './http.js';

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/json': 'json', 'text/html': 'html', 'text/plain': 'txt' };
const invalidAsset = () => new HttpError(409, 'HANDOFF_UNVERIFIED', '무결성·공개 범위를 확인할 수 없는 화면 자료가 있습니다.');
const evidenceColumns = 'e.id,e.author_id,u.display_name AS author_name,e.before_asset_id,e.after_asset_id,e.commit_hash,e.commit_message,e.root_cause,e.change_summary,e.verification,e.requester_reply_draft,e.created_at';

export function handoffRouter(pool: Pool, env: Readonly<Record<string, string | undefined>>) {
  const router = Router(), root = privateStorageRoot(env), redactor = secretRedactor(env);
  router.get('/:id/handoff.zip', async (req, res) => {
    sessionActor(req);
    const id = uuid(req.params.id, '피드백 ID');
    if (redactor.weak) throw new HttpError(409, 'HANDOFF_REDACTION', '비밀값 제외 검증 조건을 확인할 수 없습니다.');
    const { record, assets, snapshots, comments, events } = await transaction(pool, async (client) => {
      const record = await feedbackForActor(client, req.actor!, id, true);
      const assets = (await client.query("SELECT * FROM feedback_assets WHERE feedback_id=$1 AND visibility='public' ORDER BY created_at,id", [id])).rows;
      const snapshots = (await client.query('SELECT * FROM feedback_snapshots WHERE feedback_id=$1 ORDER BY captured_at,id', [id])).rows;
      const comments = (await client.query(`SELECT c.id,c.content,c.created_at,u.id AS author_id,u.display_name,
        coalesce(jsonb_agg(jsonb_build_object('user_id',m.mentioned_user_id,'display_name',mu.display_name)) FILTER(WHERE m.mentioned_user_id IS NOT NULL),'[]'::jsonb) AS mentions
        FROM feedback_comments c JOIN users u ON u.id=c.author_id LEFT JOIN feedback_mentions m ON m.comment_id=c.id LEFT JOIN users mu ON mu.id=m.mentioned_user_id
        WHERE c.feedback_id=$1 AND c.visibility='public' GROUP BY c.id,u.id ORDER BY c.created_at,c.id`, [id])).rows;
      const events = (await client.query("SELECT id,actor_id,event_type,payload,created_at FROM feedback_events WHERE feedback_id=$1 AND event_type IN ('created','assigned','status_changed','re_requested') ORDER BY created_at,id", [id])).rows;
      return { record, assets, snapshots, comments, events };
    });
    const prefix = `feedback-${id}/`, byKey = new Map(assets.map((asset) => [asset.object_key as string, asset]));
    const paths = new Map<string, string>(), bytes = new Map<string, Buffer>();
    for (const snapshot of snapshots) {
      if (!['captured', 'partial'].includes(snapshot.capture_status)) throw invalidAsset();
      for (const [field, directory, mime] of [['dom_object_key', 'snapshots', 'application/json'], ['static_html_object_key', 'snapshots', 'text/html'], ['screenshot_object_key', 'images', null]] as const) {
        const key = snapshot[field] as string | null;
        if (!key) continue;
        const asset = byKey.get(key);
        if (!asset || (mime ? asset.content_type !== mime : !asset.content_type.startsWith('image/'))) throw invalidAsset();
        if (!paths.has(key)) paths.set(key, `${directory}/${snapshot.id}.${extensions[asset.content_type]}`);
      }
    }
    for (const asset of assets) {
      if (!extensions[asset.content_type]) throw invalidAsset();
      if (!paths.has(asset.object_key)) {
        if (!asset.content_type.startsWith('image/') && !(record.context.source === 'native' && asset.kind === 'attachment' && asset.content_type === 'text/plain')) throw invalidAsset();
        paths.set(asset.object_key, `${asset.kind === 'attachment' || asset.kind === 'comment_attachment' ? 'files' : 'images'}/${asset.id}.${extensions[asset.content_type]}`);
      }
      const stored = await readStoredAsset(root, asset);
      bytes.set(asset.object_key, asset.content_type === 'text/plain' ? Buffer.from(redactor.text(stored.toString('utf8'))) : stored);
    }
    for (const snapshot of snapshots) {
      if (snapshot.dom_object_key) {
        let safe;
        try { safe = redactor.snapshot(sanitizeSnapshot(JSON.parse(bytes.get(snapshot.dom_object_key)!.toString('utf8')))); }
        catch { throw invalidAsset(); }
        bytes.set(snapshot.dom_object_key, Buffer.from(JSON.stringify(safe)));
        if (snapshot.static_html_object_key) bytes.set(snapshot.static_html_object_key, Buffer.from(snapshotHtml(safe)));
      } else if (snapshot.static_html_object_key) throw invalidAsset();
    }
    const latest = snapshots.at(-1), context = record.context;
    const nullable = (value: string | null | undefined) => value == null ? null : redactor.text(value);
    const catalog = assets.map((asset) => ({ id: asset.id, kind: asset.kind, path: paths.get(asset.object_key),
      sha256: digest(bytes.get(asset.object_key)!), size_bytes: bytes.get(asset.object_key)!.length, content_type: asset.content_type }));
    const data = {
      schema_version: 1,
      feedback: { id, project_key: redactor.known(record.project_key), kind: record.kind, title: redactor.text(record.title), content: redactor.text(record.content), status: record.status,
        requester: { id: record.requester_id, display_name: redactor.text(record.requester_name) }, assignee: record.assignee_id ? { id: record.assignee_id, display_name: redactor.text(record.assignee_name) } : null,
        created_at: record.created_at, updated_at: record.updated_at },
      context: { path: context.path ? redactor.text(context.path) : null, screen_id: nullable(context.screen_id), app_version: nullable(context.app_version), browser: nullable(context.browser),
        viewport: context.viewport ?? null, scroll: context.scroll ?? null, captured_at: latest?.captured_at ?? null,
        ...(context.source === 'native' ? { source: 'native', environment: {
          os: nullable(context.environment.os), architecture: nullable(context.environment.architecture), runtime: nullable(context.environment.runtime)
        } } : {}) },
      target: { selector_hint: latest?.target_selector ?? null, rect: latest?.target_rect ?? null },
      assets: catalog,
      comments: comments.map((comment) => ({ id: comment.id, author: { id: comment.author_id, display_name: redactor.text(comment.display_name) }, content: redactor.text(comment.content), created_at: comment.created_at,
        mentions: comment.mentions.map((user: { user_id: string; display_name: string }) => ({ ...user, display_name: redactor.text(user.display_name) })) })),
      status_history: events, exported_at: new Date().toISOString()
    };
    const template = await readFile(fileURLToPath(new URL('../../../docs/templates/handoff-README.md', import.meta.url)), 'utf8');
    const firstBefore = assets.find((asset) => asset.kind === 'before')?.object_key ?? snapshots.find((snapshot) => snapshot.screenshot_object_key)?.screenshot_object_key;
    const values: Record<string, unknown> = { feedback_id: id, project_key: data.feedback.project_key, page_path: data.context.path ?? '기록 없음', title: data.feedback.title, kind: data.feedback.kind,
      status: data.feedback.status, created_at: data.feedback.created_at, screen_id: data.context.screen_id ?? '기록 없음', viewport: data.context.viewport ? JSON.stringify(data.context.viewport) : '기록 없음',
      app_version: data.context.app_version ?? '기록 없음', content: data.feedback.content, asset_summary: catalog.length ? catalog.map((asset) => asset.path).join(', ') : '없음',
      public_comment_summary: data.comments.length ? `${data.comments.length}개, feedback.json에 전체 공개 댓글 포함` : '없음', before_image_or_none: firstBefore ? paths.get(firstBefore) : '없음' };
    const readme = template.replace(/\{\{([a-z_]+)\}\}/g, (_match, key: string) => {
      if (!Object.hasOwn(values, key)) throw new HttpError(500, 'HANDOFF_TEMPLATE', '인수인계 템플릿을 확인해 주세요.');
      return String(values[key]).replace(/[\r\n\t]/g, ' ').replaceAll('`', "'");
    }) + `\n## 화면 자료 수집 상태\n\n${snapshots.length ? snapshots.map((snapshot) => `- ${snapshot.id}: ${snapshot.capture_status}, ${redactor.text(snapshot.capture_note ?? '설명 없음').replace(/[\r\n]/g, ' ')}; ${snapshot.captured_at.toISOString()}; 위치 ${snapshot.target_selector ?? '없음'}, ${JSON.stringify(snapshot.target_rect)}`).join('\n') : '수집 자료 없음'}\n\n이미지/DOM은 마스킹·재구성된 자료이며 원본 앱의 실행 상태가 아닙니다. 수동 수정 기록은 별도 Hub 화면에서 확인합니다.\n`;
    const entries: ZipEntry[] = [{ path: `${prefix}README.md`, bytes: Buffer.from(readme) }, { path: `${prefix}feedback.json`, bytes: Buffer.from(JSON.stringify(data, null, 2)) }];
    for (const [key, path] of paths) entries.push({ path: `${prefix}${path}`, bytes: bytes.get(key)! });
    const zip = createZip(entries);
    if (redactor.contains(zip)) throw new HttpError(409, 'HANDOFF_REDACTION', '자료의 비밀값 제외 검증에 실패했습니다.');
    await transaction(pool, async (client) => {
      await feedbackForActor(client, req.actor!, id);
      await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'exported',$3)", [id, req.actor!.userId, { asset_count: catalog.length, comment_count: comments.length }]);
    });
    const stamp = new Date().toISOString().slice(0, 16).replaceAll('-', '').replaceAll(':', '').replace('T', '-');
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="feedback-${id}-${stamp}.zip"`, 'X-Content-Type-Options': 'nosniff',
      'X-Content-SHA256': digest(zip), 'Access-Control-Expose-Headers': 'X-Content-SHA256' }).send(zip);
  });

  router.get('/:id/evidence', async (req, res) => {
    sessionActor(req); const record = await feedbackForActor(pool, req.actor!, uuid(req.params.id, '피드백 ID'));
    const { rows } = await pool.query(`SELECT ${evidenceColumns} FROM feedback_evidence e JOIN users u ON u.id=e.author_id WHERE e.feedback_id=$1 ORDER BY e.created_at,e.id`, [record.id]);
    res.json({ data: rows });
  });
  router.post('/:id/evidence', async (req, res) => {
    sessionActor(req); const id = uuid(req.params.id, '피드백 ID'), body = inputObject(req.body);
    const cause = text(body.root_cause, '원인', 10000), summary = text(body.change_summary, '변경 내용', 10000), verification = text(body.verification, '수동 검증 기록', 10000);
    const commit = body.commit_hash == null || body.commit_hash === '' ? null : text(body.commit_hash, '커밋 SHA', 64);
    if (commit && !/^[0-9a-f]{7,64}$/i.test(commit)) throw new HttpError(400, 'INVALID_INPUT', '커밋 SHA 형식을 확인해 주세요.');
    const optional = (value: unknown, name: string, limit: number) => value == null || value === '' ? null : text(value, name, limit);
    const message = optional(body.commit_message, '커밋 설명', 2000), draft = optional(body.requester_reply_draft, '답변 초안', 10000);
    const before = body.before_asset_id == null ? null : uuid(body.before_asset_id, '수정 전 이미지'), after = body.after_asset_id == null ? null : uuid(body.after_asset_id, '수정 후 이미지');
    const result = await transaction(pool, async (client) => {
      await feedbackForActor(client, req.actor!, id, true);
      for (const assetId of [before, after]) if (assetId) {
        const asset = (await client.query("SELECT * FROM feedback_assets WHERE id=$1 AND feedback_id=$2 AND content_type IN ('image/png','image/jpeg','image/webp')", [assetId, id])).rows[0];
        if (!asset) throw new HttpError(400, 'INVALID_ASSET', '같은 피드백의 검증된 이미지를 지정해 주세요.');
        await readStoredAsset(root, asset);
      }
      const { rows } = await client.query(`INSERT INTO feedback_evidence(feedback_id,author_id,before_asset_id,after_asset_id,commit_hash,commit_message,root_cause,change_summary,verification,requester_reply_draft)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [id, req.actor!.userId, before, after, commit, message, cause, summary, verification, draft]);
      await client.query("INSERT INTO feedback_events(feedback_id,actor_id,event_type,payload) VALUES($1,$2,'evidence_added',$3)", [id, req.actor!.userId, { evidence_id: rows[0].id }]);
      return (await client.query(`SELECT ${evidenceColumns} FROM feedback_evidence e JOIN users u ON u.id=e.author_id WHERE e.id=$1`, [rows[0].id])).rows[0];
    });
    res.status(201).json({ data: result });
  });
  return router;
}
