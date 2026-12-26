import { useState } from 'react';
import { formatDateTime, type FeedbackAsset, type FeedbackDetail, type FeedbackEvidence } from '@feedback-hub/contracts';
import { canvasPng } from '../../../packages/widget/src/capture';
import { api, downloadHandoff, errorMessage, post } from './api';
import { ReviewedImage, type ImageReview } from './ReviewedImage';
import { Dialog, Icon, toast } from './ui';
import { useQuery } from './useQuery';

export function EvidenceEditor({ detail, onUploaded }: { detail: FeedbackDetail; onUploaded(): void }) {
  const records = useQuery<FeedbackEvidence[]>(`/feedback/${detail.id}/evidence`), [adding, setAdding] = useState(false), [downloading, setDownloading] = useState(false), [error, setError] = useState('');
  const imageName = (id: string | null) => id && (detail.assets.find((asset) => asset.id === id)?.original_filename ?? '이미지');
  return <section className="evidence-editor" aria-label="수정 기록">
    <div className="panel-actions"><button type="button" className="handoff-download" disabled={downloading} aria-busy={downloading} onClick={async () => {
      setDownloading(true); setError('');
      try { await downloadHandoff(detail.id); toast('공개 자료를 ZIP으로 내려받았습니다.'); } catch (reason) { setError(errorMessage(reason)); }
      finally { setDownloading(false); }
    }}><Icon name="download" />인수인계 ZIP</button>
    <button type="button" className="primary" onClick={() => setAdding(true)}><Icon name="plus" />기록 추가</button></div>
    {(error || records.error) && <p role="alert">{error || records.error}</p>}
    <div className="evidence-records">{!records.data && records.loading && <div className="skeleton block" />}
      {records.data?.length === 0 && <p className="empty">수정 기록이 없습니다.</p>}
      {records.data?.map((record) => <article key={record.id}><p className="muted">{record.author_name} · {formatDateTime(record.created_at)}</p>
        <dl>{([['원인', record.root_cause], ['변경 내용', record.change_summary], ['검증 결과', record.verification], ['수정 전 이미지', imageName(record.before_asset_id)], ['수정 후 이미지', imageName(record.after_asset_id)],
          ['커밋', [record.commit_hash, record.commit_message].filter(Boolean).join(' ')], ['답변 초안', record.requester_reply_draft]] as const).map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl></article>)}</div>
    <Dialog open={adding} title="수정 기록 추가" size="large" guard onClose={() => setAdding(false)}><EvidenceForm detail={detail} onUploaded={onUploaded} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); records.reload(); }} /></Dialog>
  </section>;
}

function EvidenceForm({ detail, onUploaded, onSaved, onClose }: { detail: FeedbackDetail; onUploaded(): void; onSaved(): void; onClose(): void }) {
  const [images, setImages] = useState<Record<'before' | 'after', ImageReview | null>>({ before: null, after: null }), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const existing = detail.assets.filter((asset) => asset.content_type.startsWith('image/'));
  return <form className="evidence-form" onSubmit={async (event) => {
    event.preventDefault(); setError('');
    if (Object.values(images).some((image) => image && !image.reviewed)) return setError('이미지에서 민감정보를 가렸는지 확인해 주세요.');
    const values = new FormData(event.currentTarget);
    setBusy(true);
    let uploaded = false;
    try {
      const imageId = async (kind: 'before' | 'after') => {
        const image = images[kind];
        if (!image) return values.get(`${kind}-asset-id`) || null;
        const asset = await api<FeedbackAsset>(`/feedback/${detail.id}/assets?filename=${kind}.png&kind=${kind}&visibility=${values.get('image-visibility')}`, { method: 'POST', headers: { 'X-Feedback-Reviewed': 'true' }, body: await canvasPng(image.canvas) });
        uploaded = true;
        return asset.id;
      };
      const fields = Object.fromEntries(['root_cause', 'change_summary', 'verification', 'commit_hash', 'commit_message', 'requester_reply_draft'].map((name) => [name, values.get(name)]));
      await post<FeedbackEvidence>(`/feedback/${detail.id}/evidence`, { ...fields, before_asset_id: await imageId('before'), after_asset_id: await imageId('after') });
      onSaved();
    } catch (reason) { setError(errorMessage(reason)); setBusy(false); }
    finally { if (uploaded) onUploaded(); }
  }}>
    <div className="dialog-body columns"><div>
      <label>원인<textarea name="root_cause" required maxLength={10_000} disabled={busy} autoFocus /></label>
      <label>변경 내용<textarea name="change_summary" required maxLength={10_000} disabled={busy} /></label>
      <label>검증 명령과 결과<textarea name="verification" required maxLength={10_000} disabled={busy} /></label>
      <label>공개 답변 초안 (선택, 자동 발송 없음)<textarea name="requester_reply_draft" maxLength={10_000} disabled={busy} /></label>
    </div><div>
      <label>커밋 SHA (선택)<input name="commit_hash" maxLength={64} pattern="[a-fA-F0-9]{7,64}" disabled={busy} /></label>
      <label>커밋 설명 (선택)<input name="commit_message" maxLength={2000} disabled={busy} /></label>
      {(['before', 'after'] as const).map((kind) => <fieldset key={kind}><legend>{kind === 'before' ? '수정 전 이미지' : '수정 후 이미지'}</legend>
        {!images[kind] && !!existing.length && <select name={`${kind}-asset-id`} aria-label={`기존 ${kind === 'before' ? '수정 전' : '수정 후'} 이미지`} disabled={busy}><option value="">기존 이미지 선택</option>{existing.map((asset) => <option value={asset.id} key={asset.id}>{asset.original_filename}</option>)}</select>}
        <ReviewedImage name={`${kind}-image`} value={images[kind]} disabled={busy} onChange={(image) => setImages((value) => ({ ...value, [kind]: image }))} /></fieldset>)}
      <label>새 이미지 공개 범위<select name="image-visibility" defaultValue="internal" disabled={busy}><option value="internal">내부 전용</option><option value="public">의뢰자 공개 (ZIP 포함)</option></select></label>
    </div></div>
    <footer>{error && <p role="alert">{error}</p>}<button type="button" onClick={onClose}>취소</button><button type="submit" className="primary" disabled={busy} aria-busy={busy}>저장</button></footer>
  </form>;
}
