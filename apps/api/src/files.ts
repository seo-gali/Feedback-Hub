import { Router, json, raw } from 'express';
import type { Pool } from 'pg';
import { sanitizeSnapshot, snapshotHtml } from '@feedback-hub/contracts';
import { feedbackForActor } from './feedback-access.js';
import { transaction } from './db.js';
import { HttpError, inputObject, text, uuid } from './http.js';
import { normalizeImage } from './images.js';
import { secretRedactor } from './redaction.js';
import { cleanNewFiles, privateStorageRoot, readStoredAsset, saveAsset, tooLarge } from './asset-storage.js';

const publicAsset = ({ object_key: _key, ...asset }: Record<string, unknown>) => asset;

export function filesRouter(pool: Pool, env: Readonly<Record<string, string | undefined>>, maxProjectBytes: number) {
  const router = Router();
  const root = privateStorageRoot(env);
  const redactor = secretRedactor(env);
  router.post('/:id/assets', raw({ type: () => true, limit: '10mb' }), async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID');
    if (req.get('X-Feedback-Reviewed') !== 'true') throw new HttpError(400, 'REVIEW_REQUIRED', '민감정보 마스킹과 최종 이미지 검토를 확인해 주세요.');
    const filename = text(req.query.filename, '파일 이름', 160);
    if (/[\x00-\x1f\\/:]/.test(filename)) throw new HttpError(400, 'INVALID_INPUT', '파일 이름을 확인해 주세요.');
    const kind = req.query.kind ?? 'attachment', visibility = req.query.visibility ?? 'public';
    if (!['attachment', 'before', 'after'].includes(kind as string) || !['public', 'internal'].includes(visibility as string)) throw new HttpError(400, 'INVALID_INPUT', '파일 종류·공개 범위를 확인해 주세요.');
    if (req.actor!.type === 'requester' && (visibility !== 'public' || kind !== 'attachment')) throw new HttpError(403, 'FORBIDDEN', '요청자는 공개 이미지 첨부만 가능합니다.');
    const files: string[] = [];
    let workComplete = false;
    try {
      const result = await transaction(pool, async (client) => {
        const feedback = await feedbackForActor(client, req.actor!, id, true);
        if (!Buffer.isBuffer(req.body)) throw new HttpError(400, 'INVALID_INPUT', '첨부 본문을 확인해 주세요.');
        const contentType = req.get('Content-Type')?.split(';')[0] ?? '';
        let bytes: Buffer;
        if (contentType === 'text/plain' && feedback.context.source === 'native' && kind === 'attachment') {
          if (req.body.length > 1024 * 1024) throw new HttpError(413, 'TOO_LARGE', '텍스트 첨부 한도는 1 MiB입니다.');
          const invalid = () => new HttpError(415, 'INVALID_ATTACHMENT', 'UTF-8 텍스트 파일을 확인해 주세요.');
          let content: string;
          try { content = new TextDecoder('utf-8', { fatal: true }).decode(req.body); } catch { throw invalid(); }
          if (!content.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(content)) throw invalid();
          bytes = Buffer.from(redactor.text(content));
          if (bytes.length > 1024 * 1024) throw new HttpError(413, 'TOO_LARGE', '텍스트 첨부 한도는 1 MiB입니다.');
        } else bytes = normalizeImage(req.body, contentType);
        const safeFilename = feedback.context.source === 'native' ? redactor.text(filename) : filename;
        const saved = await saveAsset(client, root, files, id, req.actor!.userId, bytes, safeFilename, contentType, maxProjectBytes, kind as string, visibility as string);
        workComplete = true;
        return saved;
      });
      res.status(result.created ? 201 : 200).json({ data: publicAsset(result.asset) });
    } catch (error) { if (!workComplete) await cleanNewFiles(files); else if (files.length) console.error('Private files preserved: commit outcome unconfirmed'); throw error; }
  });

  router.get('/:id/assets/:assetId', async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID');
    await feedbackForActor(pool, req.actor!, id);
    const { rows } = await pool.query('SELECT * FROM feedback_assets WHERE id=$1 AND feedback_id=$2', [uuid(req.params.assetId, '파일 ID'), id]);
    const asset = rows[0];
    if (!asset || (req.actor!.type === 'requester' && asset.visibility !== 'public')) throw new HttpError(404, 'NOT_FOUND', '파일을 찾을 수 없습니다.');
    const bytes = await readStoredAsset(root, asset);
    res.set({ 'Content-Type': asset.content_type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'",
      'Content-Disposition': `attachment; filename="${asset.id}.${asset.content_type === 'image/png' ? 'png' : asset.content_type === 'image/jpeg' ? 'jpg' : asset.content_type === 'image/webp' ? 'webp' : asset.content_type === 'text/html' ? 'html' : asset.content_type === 'text/plain' ? 'txt' : 'json'}"` }).send(bytes);
  });

  router.post('/:id/snapshots', json({ limit: '6mb' }), async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID'), body = inputObject(req.body);
    if (body.reviewed !== true) throw new HttpError(400, 'REVIEW_REQUIRED', '민감정보 마스킹과 화면 자료 검토를 확인해 주세요.');
    let dom: Buffer | null = null, html: Buffer | null = null;
    if (body.dom !== undefined) {
      if (Buffer.byteLength(JSON.stringify(body.dom)) > 5 * 1024 * 1024) throw tooLarge();
      try { const safe = redactor.snapshot(sanitizeSnapshot(body.dom)); dom = Buffer.from(JSON.stringify(safe)); html = Buffer.from(snapshotHtml(safe)); }
      catch { throw new HttpError(400, 'INVALID_SNAPSHOT', 'DOM 자료 검증에 실패했습니다.'); }
      if (dom.length > 5 * 1024 * 1024 || html.length > 5 * 1024 * 1024) throw tooLarge();
    }
    const imageId = body.image_asset_id === undefined ? null : uuid(body.image_asset_id, '이미지 ID');
    if (!dom && !imageId) throw new HttpError(400, 'INVALID_SNAPSHOT', '실제 DOM 또는 이미지 자료가 필요합니다.');
    const target = body.target === undefined ? {} : inputObject(body.target);
    const selector = target.selector_hint === undefined ? null : text(target.selector_hint, '요소 힌트', 120);
    if (selector && !/^[a-z][a-z0-9-]*(?::nth-of-type\(\d{1,5}\))?$/.test(selector)) throw new HttpError(400, 'INVALID_INPUT', '요소 힌트를 확인해 주세요.');
    let rect: Record<string, number> | null = null;
    if (target.rect !== undefined) {
      const source = inputObject(target.rect); rect = {};
      for (const field of ['x', 'y', 'width', 'height']) {
        const value = source[field];
        if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 10_000_000 || (['width', 'height'].includes(field) && value <= 0)) throw new HttpError(400, 'INVALID_INPUT', '선택 영역을 확인해 주세요.');
        rect[field] = Math.round(value * 100) / 100;
      }
    }
    const files: string[] = [];
    let workComplete = false;
    try {
      const record = await transaction(pool, async (client) => {
        await feedbackForActor(client, req.actor!, id, true);
        let imageKey: string | null = null;
        if (imageId) {
          const { rows } = await client.query("SELECT * FROM feedback_assets WHERE id=$1 AND feedback_id=$2 AND visibility='public' AND content_type IN ('image/png','image/jpeg','image/webp')", [imageId, id]);
          if (!rows[0]) throw new HttpError(400, 'INVALID_IMAGE', '같은 피드백의 공개 이미지를 지정해 주세요.');
          await readStoredAsset(root, rows[0]); imageKey = rows[0].object_key;
        }
        const domAsset = dom ? await saveAsset(client, root, files, id, req.actor!.userId, dom, 'snapshot.json', 'application/json', maxProjectBytes) : null;
        const htmlAsset = html ? await saveAsset(client, root, files, id, req.actor!.userId, html, 'snapshot.html', 'text/html', maxProjectBytes) : null;
        const captureStatus = dom || body.capture_status === 'partial' ? 'partial' : 'captured';
        const note = dom ? '외부 자원·입력·민감 영역을 제외한 정적 구조입니다. 원본 화면과 다를 수 있습니다.' : '사용자가 직접 검토한 이미지 자료입니다. DOM 자료는 없습니다.';
        const existing = await client.query(`SELECT id FROM feedback_snapshots WHERE feedback_id=$1 AND dom_object_key IS NOT DISTINCT FROM $2 AND screenshot_object_key IS NOT DISTINCT FROM $3
          AND target_selector IS NOT DISTINCT FROM $4 AND target_rect IS NOT DISTINCT FROM $5::jsonb`, [id, domAsset?.asset.object_key ?? null, imageKey, selector, rect]);
        if (existing.rows[0]) { workComplete = true; return { id: existing.rows[0].id, duplicate: true }; }
        const { rows } = await client.query(`INSERT INTO feedback_snapshots(feedback_id,dom_object_key,static_html_object_key,screenshot_object_key,target_selector,target_rect,capture_status,capture_note)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [id, domAsset?.asset.object_key ?? null, htmlAsset?.asset.object_key ?? null, imageKey, selector, rect, captureStatus, note]);
        workComplete = true;
        return { id: rows[0].id, duplicate: false };
      });
      res.status(record.duplicate ? 200 : 201).json({ data: { id: record.id } });
    } catch (error) { if (!workComplete) await cleanNewFiles(files); else if (files.length) console.error('Private files preserved: commit outcome unconfirmed'); throw error; }
  });

  router.get('/:id/snapshots/:snapshotId', async (req, res) => {
    const id = uuid(req.params.id, '피드백 ID');
    await feedbackForActor(pool, req.actor!, id);
    const format = req.query.format ?? 'dom';
    if (!['dom', 'html', 'image'].includes(format as string)) throw new HttpError(400, 'INVALID_INPUT', '자료 형식을 확인해 주세요.');
    const column = format === 'dom' ? 'dom_object_key' : format === 'html' ? 'static_html_object_key' : 'screenshot_object_key';
    const { rows } = await pool.query(`SELECT a.* FROM feedback_snapshots s JOIN feedback_assets a ON a.object_key=s.${column} AND a.feedback_id=s.feedback_id
      WHERE s.id=$1 AND s.feedback_id=$2 AND a.visibility='public'`, [uuid(req.params.snapshotId, '화면 자료 ID'), id]);
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '검증된 화면 자료를 찾을 수 없습니다.');
    const bytes = await readStoredAsset(root, rows[0]);
    res.set({ 'Content-Type': rows[0].content_type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': 'attachment' }).send(bytes);
  });
  return router;
}
