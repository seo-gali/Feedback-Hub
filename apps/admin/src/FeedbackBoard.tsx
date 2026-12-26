import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { FEEDBACK_KINDS, FEEDBACK_KIND_LABELS, FEEDBACK_STATUSES, FEEDBACK_STATUS_LABELS, FEEDBACK_TRANSITIONS, type FeedbackDetail, type FeedbackListResponse, type FeedbackNotification, type FeedbackRecord, type FeedbackStatus } from '@feedback-hub/contracts';
import { errorMessage, post, type Member, type Project, type Session } from './api';
import { FeedbackCards } from './FeedbackCards';
import { FeedbackPanel } from './FeedbackPanel';
import { NewFeedback } from './NewFeedback';
import { Confirm, Icon, IconButton, Pager, SearchField, Segmented, SidePanel, toast, useLinger } from './ui';
import { useQuery } from './useQuery';

export type FeedbackChange = { status?: FeedbackStatus; assignee_id?: string | null };
const noFilters = { status: '', kind: '', assignee_id: '', q: '' };

export function FeedbackBoard({ session, project, notification }: { session: Session; project: Project; notification: FeedbackNotification | null }) {
  const [filters, setFilters] = useState(noFilters), [page, setPage] = useState(1), [view, setView] = useState<'board' | 'list'>('board');
  const [selectedId, setSelectedId] = useState(notification?.feedback_id ?? null), [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false), [savingId, setSavingId] = useState(''), [finishing, setFinishing] = useState<FeedbackRecord | null>(null);
  const isAdmin = project.role === 'admin', filtered = Object.values(filters).some(Boolean);
  const query = new URLSearchParams({ project_key: project.project_key, page: String(page), limit: '50', ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) });
  const list = useQuery<FeedbackListResponse>(`/feedback?${query}`, 'list', revision);
  const members = useQuery<Member[]>(`/projects/${encodeURIComponent(project.project_key)}/members`).data ?? [];
  const shownId = useLinger(selectedId);
  const detail = useQuery<FeedbackDetail>(shownId && `/feedback/${shownId}`, shownId, revision);
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => { if (notification) { setSelectedId(notification.feedback_id); refresh(); } }, [notification]);

  const search = (changes: Partial<typeof noFilters>) => { setFilters({ ...filters, ...changes }); setPage(1); };
  const apply = (id: string, changes: Partial<FeedbackRecord>) => {
    list.mutate((value) => ({ ...value, items: value.items.map((item) => item.id === id ? { ...item, ...changes } : item) }));
    detail.mutate((value) => value.id === id ? { ...value, ...changes } : value);
  };
  const save = async (record: FeedbackRecord, change: FeedbackChange) => {
    setSavingId(record.id);
    flushSync(() => apply(record.id, { ...change, ...(change.assignee_id === undefined ? {} : { assignee_name: members.find((member) => member.id === change.assignee_id)?.display_name ?? null }) }));
    try { apply(record.id, await post<FeedbackRecord>(`/feedback/${record.id}`, { expected_version: record.version, ...change }, 'PATCH')); }
    catch (reason) { apply(record.id, record); toast(errorMessage(reason), true); }
    finally { setSavingId(''); refresh(); }
  };
  const move = (record: FeedbackRecord, status: FeedbackStatus) => {
    if (status === 'done') { setFinishing(record); return false; }
    void save(record, { status });
    return true;
  };
  const close = () => {
    const card = document.querySelector<HTMLElement>(`[data-id="${selectedId}"] button`);
    setSelectedId(null); (card ?? document.querySelector('main'))?.focus({ preventScroll: true });
  };
  const summary = list.data?.items.find((item) => item.id === shownId);

  return <section className="feedback-board" data-panel={selectedId ? '' : undefined}>
    <div className="filters" aria-busy={list.loading}>
      <select aria-label="상태" value={filters.status} onChange={(event) => search({ status: event.target.value })}>
        <option value="">전체 상태</option>{FEEDBACK_STATUSES.map((status) => <option key={status} value={status}>{FEEDBACK_STATUS_LABELS[status]}</option>)}</select>
      <select aria-label="유형" value={filters.kind} onChange={(event) => search({ kind: event.target.value })}>
        <option value="">전체 유형</option>{FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind}>{FEEDBACK_KIND_LABELS[kind]}</option>)}</select>
      <select aria-label="담당자" value={filters.assignee_id} onChange={(event) => search({ assignee_id: event.target.value })}>
        <option value="">전체 담당자</option><option value="unassigned">미배정</option>{members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}</select>
      <IconButton icon="refresh" label="새로고침" onClick={refresh} />
      <SearchField label="피드백 검색" value={filters.q} onSearch={(q) => search({ q })} />
      <Segmented<'board' | 'list'> label="보기" value={view} onChange={setView} options={[['board', <Icon name="board" />, '보드'], ['list', <Icon name="list" />, '목록']]} />
      <button type="button" className="primary new-feedback" onClick={() => setCreating(true)}><Icon name="plus" /><span>새 피드백</span></button>
    </div>
    {list.error && <p role="alert">{list.error}</p>}
    <FeedbackCards list={list.data} loading={list.loading} view={view} selectedId={selectedId} lane={filters.status as FeedbackStatus | ''}
      accepts={(record, status) => isAdmin && !savingId && FEEDBACK_TRANSITIONS[record.status].includes(status)} draggable={isAdmin} onMove={move} onSelect={setSelectedId}
      empty={filtered ? <><p>조건에 맞는 피드백이 없습니다.</p><button type="button" onClick={() => search(noFilters)}>조건 초기화</button></> : <p>접수된 피드백이 없습니다.</p>} />
    {list.data && <Pager value={list.data} unit="건" disabled={list.loading} onPage={setPage} />}
    <SidePanel open={Boolean(selectedId)} className="feedback-detail" label="피드백 상세" onClose={close}>
      <header><h2>{(detail.data ?? summary)?.title}</h2><IconButton icon="close" label="상세 닫기" onClick={close} /></header>
      {detail.error && <p role="alert">{detail.error}</p>}
      {detail.data ? <FeedbackPanel key={detail.data.id} detail={detail.data} members={members} isAdmin={isAdmin} userId={session.user.id} saving={savingId === detail.data.id} revision={revision}
        focus={notification?.feedback_id === detail.data.id ? notification : null} onSave={(change) => save(detail.data!, change)} onChanged={(record) => { apply(record.id, record); refresh(); }} />
        : !detail.error && <div className="panel-loading" aria-busy="true"><div className="skeleton line" /><div className="skeleton block" /><div className="skeleton bubble" /><div className="skeleton bubble own" /></div>}
    </SidePanel>
    <NewFeedback open={creating} projectKey={project.project_key} onClose={() => setCreating(false)} onCreated={(record) => { setCreating(false); setSelectedId(record.id); refresh(); }} />
    <Confirm open={Boolean(finishing)} title="반영됨으로 바꿀까요?" action="반영" onClose={() => setFinishing(null)} onConfirm={() => { if (finishing) void save(finishing, { status: 'done' }); setFinishing(null); }}>
      <p>{finishing?.title}</p><p className="muted">이후에는 의뢰자만 재요청할 수 있습니다.</p></Confirm>
  </section>;
}
