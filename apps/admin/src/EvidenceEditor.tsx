import { useEffect, useState } from 'react';
import type { FeedbackAsset, FeedbackEvidence } from '@feedback-hub/contracts';
import { canvasPng } from '../../../packages/widget/src/capture';
import { api, apiFile } from './api';
import { ReviewedImage, type ImageReview } from './ReviewedImage';

export function EvidenceEditor({ feedbackId, assets, onUploaded }: { feedbackId: string; assets: FeedbackAsset[]; onUploaded(asset: FeedbackAsset): void }) {
  const [records, setRecords] = useState<FeedbackEvidence[]>([]), [reload, setReload] = useState(0);
  const [before, setBefore] = useState<ImageReview | null>(null), [after, setAfter] = useState<ImageReview | null>(null);
  const [posting, setPosting] = useState(false), [downloading, setDownloading] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void api<FeedbackEvidence[]>(`/feedback/${feedbackId}/evidence`, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setRecords(data); }).catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '수정 기록 조회 실패'); });
    return () => controller.abort();
  }, [feedbackId, reload]);
  const images = assets.filter((asset) => asset.content_type.startsWith('image/'));
  const imageName = (id: string | null) => id ? assets.find((asset) => asset.id === id)?.original_filename ?? '이미지 참조' : '없음';
  return <section className="evidence-editor" aria-label="인수인계와 수정 기록">
    <h3>인수인계·수정 기록</h3>
    <button type="button" className="handoff-download" disabled={downloading} onClick={async () => {
      setDownloading(true); setError('');
      try {
        const blob = await apiFile(`/feedback/${feedbackId}/handoff.zip`), url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = `feedback-${feedbackId}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.zip`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage('ZIP 해시 검증 후 다운로드했습니다. 공개 자료만 포함됩니다.');
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'ZIP 다운로드 실패'); }
      finally { setDownloading(false); }
    }}>{downloading ? 'ZIP 검증 중…' : '개발 인수인계 ZIP'}</button>
    <p>수동 작업 기록입니다. 명령 실행·코드 변경·커밋·공개 답변 발송은 별도로 수행하세요.</p>
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    <div className="evidence-records">{records.map((record) => <article key={record.id}>
      <p>{record.author_name} · {new Date(record.created_at).toLocaleString()}</p>
      <dl><dt>원인</dt><dd>{record.root_cause}</dd><dt>변경 내용</dt><dd>{record.change_summary}</dd><dt>실제 검증 명령·결과</dt><dd><pre>{record.verification}</pre></dd>
        <dt>수정 전 / 후 이미지</dt><dd>{imageName(record.before_asset_id)} / {imageName(record.after_asset_id)}</dd>
        <dt>커밋</dt><dd>{record.commit_hash ?? '없음'} {record.commit_message}</dd><dt>공개 답변 초안</dt><dd>{record.requester_reply_draft ?? '없음'}</dd></dl>
    </article>)}</div>
    <form className="evidence-form" onSubmit={async (event) => {
      event.preventDefault(); setError(''); setMessage('');
      if ((before && !before.reviewed) || (after && !after.reviewed)) { setError('전후 이미지의 민감정보 마스킹을 최종 확인해 주세요.'); return; }
      const form = event.currentTarget, values = new FormData(form); setPosting(true);
      try {
        const upload = async (value: ImageReview | null, kind: 'before' | 'after') => {
          if (!value) return String(values.get(`${kind}-asset-id`) ?? '') || null;
          const asset = await api<FeedbackAsset>(`/feedback/${feedbackId}/assets?filename=${kind}.png&kind=${kind}&visibility=${values.get('image-visibility')}`, {
            method: 'POST', headers: { 'X-Feedback-Reviewed': 'true' }, body: await canvasPng(value.canvas)
          });
          onUploaded(asset); return asset.id;
        };
        const beforeId = await upload(before, 'before'), afterId = await upload(after, 'after');
        await api<FeedbackEvidence>(`/feedback/${feedbackId}/evidence`, { method: 'POST', body: JSON.stringify({
          root_cause: values.get('root_cause'), change_summary: values.get('change_summary'), verification: values.get('verification'), commit_hash: values.get('commit_hash'),
          commit_message: values.get('commit_message'), requester_reply_draft: values.get('requester_reply_draft'), before_asset_id: beforeId, after_asset_id: afterId
        }) });
        form.reset(); setBefore(null); setAfter(null); setReload((value) => value + 1); setMessage('수정 기록을 저장했습니다. 공개 답변은 발송하지 않았습니다.');
      } catch (reason) { setError(`${reason instanceof Error ? reason.message : '수정 기록 저장 실패'} 첨부가 먼저 저장됐을 수 있습니다. 재시도 전에 기존 자료와 기록을 확인하세요.`); }
      finally { setPosting(false); }
    }}>
      <label>원인·확인 불가 이유<textarea name="root_cause" required maxLength={10000} disabled={posting} /></label>
      <label>실제 변경 내용<textarea name="change_summary" required maxLength={10000} disabled={posting} /></label>
      <label>실제 검증 명령·종료 코드·결과<textarea name="verification" required maxLength={10000} disabled={posting} /></label>
      <label>커밋 SHA (선택)<input name="commit_hash" maxLength={64} pattern="[a-fA-F0-9]{7,64}" disabled={posting} /></label>
      <label>커밋 설명 (선택)<input name="commit_message" maxLength={2000} disabled={posting} /></label>
      <label>공개 답변 초안 (자동 발송 없음)<textarea name="requester_reply_draft" maxLength={10000} disabled={posting} /></label>
      <label>새 이미지 공개 범위<select name="image-visibility" defaultValue="internal" disabled={posting}><option value="internal">내부 전용</option><option value="public">공개 · 의뢰자와 ZIP에 포함</option></select></label>
      {(['before', 'after'] as const).map((kind) => <label key={kind}>{kind === 'before' ? '기존 수정 전 이미지' : '기존 수정 후 이미지'}<select name={`${kind}-asset-id`} disabled={posting}><option value="">없음</option>{images.map((asset) => <option value={asset.id} key={asset.id}>{asset.original_filename} · {asset.visibility === 'internal' ? '내부' : '공개'}</option>)}</select></label>)}
      <ReviewedImage name="before-image" label="새 수정 전 이미지" value={before} disabled={posting} onChange={setBefore} />
      <ReviewedImage name="after-image" label="새 수정 후 이미지" value={after} disabled={posting} onChange={setAfter} />
      <button type="submit" disabled={posting}>{posting ? '저장 중…' : '수정 결과 수동 기록'}</button>
    </form>
  </section>;
}
