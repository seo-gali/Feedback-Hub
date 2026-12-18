import { useEffect, useState } from 'react';
import type { FeedbackDetail } from '@feedback-hub/contracts';
import { apiFile } from './api';
import { EvidenceEditor } from './EvidenceEditor';

export function EvidenceViewer({ detail }: { detail: FeedbackDetail }) {
  const [assets, setAssets] = useState(detail.assets);
  useEffect(() => setAssets(detail.assets), [detail.assets]);
  const [selection, setSelection] = useState<{ path: string; type: 'image' | 'html' | 'dom' } | null>(null);
  const [preview, setPreview] = useState<{ type: 'image' | 'html' | 'dom'; value: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    let imageUrl = '';
    setLoading(true); setError(''); setPreview(null);
    void (async () => {
      try {
        const blob = await apiFile(selection.path, controller.signal);
        if (controller.signal.aborted) return;
        const value = selection.type === 'image' ? (imageUrl = URL.createObjectURL(blob)) : await blob.text();
        if (!controller.signal.aborted) setPreview({ type: selection.type, value });
      } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '자료 조회 실패'); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => { controller.abort(); if (imageUrl) URL.revokeObjectURL(imageUrl); };
  }, [selection]);

  return <section className="evidence-viewer" aria-label="화면 증거">
    <h3>화면 증거</h3>
    {!detail.snapshots.length && <p>화면 자료가 없습니다. 텍스트 접수와 자료 전송 상태는 별개입니다.</p>}
    {detail.snapshots.map((snapshot) => <div className="snapshot" key={snapshot.id}>
      <p>{snapshot.capture_status === 'partial' ? '부분 수집' : snapshot.capture_status === 'captured' ? '이미지 수집' : '수집 상태 미확인'} · {new Date(snapshot.captured_at).toLocaleString()}</p>
      <p>{snapshot.capture_note}</p>
      {snapshot.target_rect && <p>문제 위치: {snapshot.target_selector ?? '선택 영역'} · {snapshot.target_rect.width} × {snapshot.target_rect.height}</p>}
      <div className="evidence-actions">{(['image', 'html', 'dom'] as const).map((type) => <button type="button" key={type}
        disabled={!snapshot[`has_${type}`] || loading} onClick={() => setSelection({ path: `/feedback/${detail.id}/snapshots/${snapshot.id}?format=${type}`, type })}>
        {type === 'image' ? '이미지 보기' : type === 'html' ? '정적 HTML 보기' : 'DOM 정보 보기'}
      </button>)}</div>
    </div>)}
    {loading && <p role="status">자료 조회 중…</p>}
    {error && <p role="alert">{error}</p>}
    {preview?.type === 'image' && <img className="evidence-image" src={preview.value} alt="저장 당시 화면 자료" onError={() => setError('이미지를 열지 못했습니다. 수집 실패 또는 파일 상태를 확인해 주세요.')} />}
    {preview?.type === 'html' && <><p>저장 당시의 정적 구조 사본입니다. 원본 앱의 동작·화면 복원을 보장하지 않습니다.</p>
      <iframe title="정적 HTML 사본" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.value} /></>}
    {preview?.type === 'dom' && <pre className="dom-preview">{preview.value}</pre>}
    <h3>첨부 파일</h3>
    {!assets.length ? <p>첨부 없음</p> : <ul>{assets.map((asset) => <li key={asset.id}>
      <span>{asset.original_filename} · {asset.size_bytes.toLocaleString()} bytes · {asset.visibility === 'internal' ? '내부' : '공개'}</span>{' '}
      <button type="button" onClick={async () => {
        setError('');
        try {
          const blob = await apiFile(`/feedback/${detail.id}/assets/${asset.id}`);
          const url = URL.createObjectURL(blob), link = document.createElement('a');
          link.href = url; link.download = asset.original_filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (reason) { setError(reason instanceof Error ? reason.message : '다운로드 실패'); }
      }}>다운로드</button>{asset.content_type.startsWith('image/') && <button type="button" onClick={() => setSelection({ path: `/feedback/${detail.id}/assets/${asset.id}`, type: 'image' })}>이미지 보기</button>}
    </li>)}</ul>}
    <EvidenceEditor key={detail.id} feedbackId={detail.id} assets={assets} onUploaded={(asset) => setAssets((current) => current.some((item) => item.id === asset.id) ? current : [...current, asset])} />
  </section>;
}
