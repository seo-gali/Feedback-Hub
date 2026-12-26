import { useEffect, useState } from 'react';
import { FEEDBACK_KIND_LABELS, FEEDBACK_STATUSES, FEEDBACK_STATUS_LABELS, FEEDBACK_TRANSITIONS, formatDateTime, type FeedbackDetail, type FeedbackNotification, type FeedbackRecord, type FeedbackStatus } from '@feedback-hub/contracts';
import { errorMessage, post, type Member } from './api';
import { Discussion } from './Discussion';
import { EvidenceEditor } from './EvidenceEditor';
import { EvidenceViewer } from './EvidenceViewer';
import type { FeedbackChange } from './FeedbackBoard';
import { StatusChip, TabPanel, Tabs } from './ui';

type Tab = 'discussion' | 'evidence' | 'records';

export function FeedbackPanel({ detail, members, isAdmin, userId, saving, revision, focus, onSave, onChanged }: {
  detail: FeedbackDetail; members: Member[]; isAdmin: boolean; userId: string; saving: boolean; revision: number; focus: FeedbackNotification | null; onSave(change: FeedbackChange): void; onChanged(record: FeedbackRecord): void;
}) {
  const [tab, setTab] = useState<Tab>('discussion'), [visited, setVisited] = useState<Tab[]>(['discussion']);
  useEffect(() => { if (focus) setTab('discussion'); }, [focus]);
  const choose = (next: Tab) => { setTab(next); setVisited((value) => value.includes(next) ? value : [...value, next]); };
  const { context } = detail, id = `feedback-${detail.id}`;
  const facts = [['접수', formatDateTime(detail.created_at)], ['의뢰자', detail.requester_name], ['담당자', isAdmin ? null : detail.assignee_name ?? '미배정'], ['화면', [context.path, context.screen_id].filter(Boolean).join(' · ')],
    ['실행 환경', [context.environment?.os, context.environment?.architecture, context.environment?.runtime].filter(Boolean).join(' · ')], ['앱 버전', context.app_version]].filter(([, value]) => value);
  return <>
    <div className="feedback-status"><StatusChip status={detail.status} /><span className="kind" data-kind={detail.kind}>{FEEDBACK_KIND_LABELS[detail.kind]}</span></div>
    {isAdmin && <Assignment key={detail.version} detail={detail} members={members} saving={saving} onSave={onSave} />}
    <Tabs label="피드백 자료" id={id} value={tab} onChange={choose} options={[['discussion', '대화'], ['evidence', `자료 ${detail.snapshots.length + detail.assets.length}`], ['records', '수정 기록']]} />
    <TabPanel id={id} name="discussion" value={tab}>
      <p className="feedback-content">{detail.content}</p>
      <dl className="facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <Discussion feedback={detail} members={members} focus={focus} revision={revision} />
      {detail.requester_id === userId && ['done', 'hold'].includes(detail.status) && <ReRequest detail={detail} onChanged={onChanged} />}
    </TabPanel>
    <TabPanel id={id} name="evidence" value={tab}>{visited.includes('evidence') && <EvidenceViewer detail={detail} />}</TabPanel>
    <TabPanel id={id} name="records" value={tab}>{visited.includes('records') && <EvidenceEditor detail={detail} onUploaded={() => onChanged(detail)} />}</TabPanel>
  </>;
}

function Assignment({ detail, members, saving, onSave }: { detail: FeedbackDetail; members: Member[]; saving: boolean; onSave(change: FeedbackChange): void }) {
  const [status, setStatus] = useState(detail.status), [assignee, setAssignee] = useState(detail.assignee_id ?? '');
  const change: FeedbackChange = { ...(status === detail.status ? {} : { status }), ...(assignee === (detail.assignee_id ?? '') ? {} : { assignee_id: assignee || null }) };
  return <form className="assignment-form" onSubmit={(event) => { event.preventDefault(); onSave(change); }}>
    <select aria-label="처리 상태" value={status} disabled={saving} onChange={(event) => setStatus(event.target.value as FeedbackStatus)}>
      {FEEDBACK_STATUSES.map((value) => <option key={value} value={value} disabled={value !== detail.status && !FEEDBACK_TRANSITIONS[detail.status].includes(value)}>{FEEDBACK_STATUS_LABELS[value]}</option>)}</select>
    <select aria-label="담당자 지정" value={assignee} disabled={saving} onChange={(event) => setAssignee(event.target.value)}>
      <option value="">미배정</option>{members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}</select>
    <button className="primary" disabled={saving || !Object.keys(change).length} aria-busy={saving}>변경 저장</button>
  </form>;
}

function ReRequest({ detail, onChanged }: { detail: FeedbackDetail; onChanged(record: FeedbackRecord): void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <form className="re-request-form" onSubmit={async (event) => {
    event.preventDefault();
    const content = new FormData(event.currentTarget).get('content');
    setBusy(true); setError('');
    try { onChanged(await post<FeedbackRecord>(`/feedback/${detail.id}/re-request`, { expected_version: detail.version, content })); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }}><label>남아 있는 문제 (선택)<textarea name="content" maxLength={5000} disabled={busy} /></label>{error && <p role="alert">{error}</p>}<button disabled={busy}>재요청</button></form>;
}
