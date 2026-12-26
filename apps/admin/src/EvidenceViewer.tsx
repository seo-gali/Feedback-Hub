import { useEffect, useState } from 'react';
import { formatDateTime, type FeedbackAsset, type FeedbackDetail, type FeedbackSnapshot } from '@feedback-hub/contracts';
import { apiFile, errorMessage, saveFile } from './api';
import { Dialog, IconButton, Segmented, toast } from './ui';

type Format = 'image' | 'html' | 'dom';
const names: Record<Format, string> = { image: '이미지 보기', html: '정적 HTML 보기', dom: 'DOM 정보 보기' };
const megabyte = 1024 * 1024;
const fileSize = (bytes: number) => bytes >= megabyte ? `${(bytes / megabyte).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function useFile(path: string | null, format: Format) {
  const [file, setFile] = useState<{ path: string; value?: string; error?: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let url = '';
    apiFile(path, controller.signal).then(async (blob) => {
      const value = format === 'image' ? URL.createObjectURL(blob) : await blob.text();
      if (format === 'image') url = value;
      if (controller.signal.aborted) URL.revokeObjectURL(url); else setFile({ path, value });
    }).catch((reason) => { if (!controller.signal.aborted) setFile({ path, error: errorMessage(reason) }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [path, format]);
  return file?.path === path ? file : null;
}

function Preview({ path, format }: { path: string; format: Format }) {
  const file = useFile(path, format), [large, setLarge] = useState(false), [broken, setBroken] = useState(false);
  if (!file) return <div className="skeleton block" role="status" aria-label="자료 불러오는 중" />;
  if (file.error || broken) return <p role="alert">{file.error ?? '이미지를 열지 못했습니다. 파일 상태를 확인해 주세요.'}</p>;
  if (format === 'dom') return <pre className="dom-preview" tabIndex={0}>{file.value}</pre>;
  if (format === 'html') return <><p className="muted">저장 당시 구조를 재구성한 사본입니다. 원본 화면과 다를 수 있습니다.</p><iframe title="정적 HTML 사본" sandbox="" referrerPolicy="no-referrer" srcDoc={file.value} /></>;
  return <><button type="button" className="enlarge" aria-label="이미지 크게 보기" onClick={() => setLarge(true)}><img className="evidence-image" src={file.value} alt="저장 당시 화면 자료" onError={() => setBroken(true)} /></button>
    <Dialog open={large} title="화면 자료" size="large" onClose={() => setLarge(false)}><div className="dialog-body"><img src={file.value} alt="확대한 화면 자료" /></div></Dialog></>;
}

function Snapshot({ feedbackId, snapshot }: { feedbackId: string; snapshot: FeedbackSnapshot }) {
  const formats = (['image', 'html', 'dom'] as const).filter((format) => snapshot[`has_${format}`]);
  const [format, setFormat] = useState<Format | undefined>(formats[0]);
  return <article className="snapshot">
    <p className="muted">{formatDateTime(snapshot.captured_at)}{snapshot.capture_status === 'partial' && ' · 부분 캡처'}{snapshot.target_rect && ` · 선택 영역 ${Math.round(snapshot.target_rect.width)} × ${Math.round(snapshot.target_rect.height)}`}</p>
    {format && <><div className="evidence-actions"><Segmented<Format> label="자료 형식" value={format} onChange={setFormat} options={formats.map((value) => [value, names[value]] as const)} /></div>
      <Preview path={`/feedback/${feedbackId}/snapshots/${snapshot.id}?format=${format}`} format={format} /></>}
    {snapshot.capture_note && <p className="muted">{snapshot.capture_note}</p>}
  </article>;
}

function Attachment({ feedbackId, asset }: { feedbackId: string; asset: FeedbackAsset }) {
  const [open, setOpen] = useState(false), path = `/feedback/${feedbackId}/assets/${asset.id}`;
  return <li><div className="attachment"><span>{asset.original_filename}</span><small>{fileSize(asset.size_bytes)}{asset.visibility === 'internal' && ' · 내부'}</small>
    <IconButton icon="download" label={`${asset.original_filename} 다운로드`} data-tip="다운로드" onClick={async () => {
      try { saveFile(await apiFile(path), asset.original_filename); } catch (reason) { toast(errorMessage(reason), true); }
    }} />
    {asset.content_type.startsWith('image/') && <IconButton icon="eye" label={`${asset.original_filename} 보기`} data-tip="보기" aria-expanded={open} onClick={() => setOpen(!open)} />}</div>
    {open && <Preview path={path} format="image" />}</li>;
}

export function EvidenceViewer({ detail }: { detail: FeedbackDetail }) {
  return <section className="evidence-viewer" aria-label="화면 자료">
    {!detail.snapshots.length && !detail.assets.length && <p className="empty">첨부된 자료가 없습니다.</p>}
    {detail.snapshots.map((snapshot) => <Snapshot key={snapshot.id} feedbackId={detail.id} snapshot={snapshot} />)}
    {!!detail.assets.length && <><h3>첨부 파일</h3><ul>{detail.assets.map((asset) => <Attachment key={asset.id} feedbackId={detail.id} asset={asset} />)}</ul></>}
  </section>;
}
