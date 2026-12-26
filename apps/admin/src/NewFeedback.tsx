import { useState } from 'react';
import { FEEDBACK_KINDS, FEEDBACK_KIND_LABELS, type FeedbackKind, type FeedbackRecord } from '@feedback-hub/contracts';
import { errorMessage, post } from './api';
import { Dialog, Segmented } from './ui';

export function NewFeedback({ open, projectKey, onClose, onCreated }: { open: boolean; projectKey: string; onClose(): void; onCreated(record: FeedbackRecord): void }) {
  return <Dialog open={open} title="새 피드백" guard onClose={onClose}><Form projectKey={projectKey} onClose={onClose} onCreated={onCreated} /></Dialog>;
}

function Form({ projectKey, onClose, onCreated }: { projectKey: string; onClose(): void; onCreated(record: FeedbackRecord): void }) {
  const [kind, setKind] = useState<FeedbackKind>('bug'), [submissionId] = useState(() => crypto.randomUUID()), [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <form onSubmit={async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      onCreated(await post<FeedbackRecord>('/feedback', { project_key: projectKey, kind, title: data.get('title'), content: data.get('content'), client_submission_id: submissionId,
        context: { path: location.pathname, viewport: { width: innerWidth, height: innerHeight }, scroll: { x: Math.round(scrollX), y: Math.round(scrollY) } } }));
    } catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }}>
    <div className="dialog-body">
      <Segmented<FeedbackKind> label="유형" value={kind} onChange={setKind} options={FEEDBACK_KINDS.map((value) => [value, FEEDBACK_KIND_LABELS[value]] as const)} />
      <label>제목<input name="title" maxLength={160} autoFocus required /></label>
      <label>내용<textarea name="content" maxLength={10_000} required rows={6} /></label>
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><button type="button" onClick={onClose}>취소</button><button className="primary" disabled={busy} aria-busy={busy}>접수</button></footer>
  </form>;
}
