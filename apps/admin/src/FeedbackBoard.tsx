import { useEffect, useState } from 'react';
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, FEEDBACK_TRANSITIONS, FEEDBACK_STATUS_LABELS as statuses, type FeedbackKind, type FeedbackStatus, type FeedbackRecord, type FeedbackListResponse, type FeedbackDetail, type FeedbackNotification } from '@feedback-hub/contracts';
import { api, type Session } from './api';
import { EvidenceViewer } from './EvidenceViewer';
import { Discussion } from './Discussion';

const kinds: Record<FeedbackKind, string> = { bug: '버그', improvement: '개선 제안', ai: 'AI 품질', other: '기타' };
const initialFilters = { status: '', kind: '', assignee_id: '', q: '', page: 1 };
interface Member { id: string; display_name: string; role: 'member' | 'admin' }

export function FeedbackBoard({ session, notification, initialProjectKey }: { session: Session; notification: FeedbackNotification | null; initialProjectKey: string }) {
  const [projectKey, setProjectKey] = useState(() => session.projects.some((project) => project.project_key === initialProjectKey) ? initialProjectKey : session.projects[0]?.project_key ?? '');
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [list, setList] = useState<FeedbackListResponse>({ items: [], page: 1, limit: 20, total: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FeedbackDetail | null>(null);
  const [editStatus, setEditStatus] = useState<FeedbackStatus>('received');
  const [editAssignee, setEditAssignee] = useState('');
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
  const [reload, setReload] = useState(0);
  const [detailReload, setDetailReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isAdmin = session.projects.find((project) => project.project_key === projectKey)?.role === 'admin';
  const filtered = Boolean(filters.status || filters.kind || filters.assignee_id || filters.q);

  useEffect(() => {
    if (!notification || !session.projects.some((project) => project.project_key === notification.project_key)) return;
    setProjectKey(notification.project_key); setFilters(initialFilters); setSearch(''); setSelectedId(notification.feedback_id); setDetailReload((value) => value + 1);
  }, [notification, session.projects]);

  useEffect(() => {
    let active = true;
    if (projectKey) api<Member[]>(`/projects/${encodeURIComponent(projectKey)}/members`)
      .then((value) => { if (active) setMembers(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '구성원 조회 실패'); });
    return () => { active = false; };
  }, [projectKey]);

  useEffect(() => {
    let active = true;
    if (!projectKey) return;
    setLoading(true); setError('');
    setList((previous) => ({ ...previous, items: [], total: 0 }));
    const query = new URLSearchParams({ project_key: projectKey, page: String(filters.page) });
    for (const field of ['status', 'kind', 'assignee_id', 'q'] as const) if (filters[field]) query.set(field, filters[field]);
    api<FeedbackListResponse>(`/feedback?${query}`).then((value) => { if (active) setList(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '피드백 조회 실패'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectKey, filters, reload]);

  useEffect(() => {
    let active = true;
    setDetail((previous) => previous?.id === selectedId && previous.project_key === projectKey ? previous : null);
    if (selectedId) api<FeedbackDetail>(`/feedback/${selectedId}`).then((value) => {
      if (active) { setDetail(value); setEditStatus(value.status); setEditAssignee(value.assignee_id ?? ''); }
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '상세 조회 실패'); });
    return () => { active = false; };
  }, [selectedId, projectKey, detailReload]);

  if (!session.projects.length) return <section className="empty"><h1>피드백 관리</h1><p>소속 프로젝트가 없습니다. 프로젝트 관리자에게 문의하세요.</p></section>;
  return <section id="feedback" className="feedback-board">
    <h1>피드백 관리</h1>
    <div className="filters">
      <label>프로젝트<select value={projectKey} disabled={creating || saving} onChange={(event) => {
        setProjectKey(event.target.value); setFilters(initialFilters); setSearch(''); setSelectedId(null); setDetail(null); setMembers([]); setSubmissionId(crypto.randomUUID());
      }}>{session.projects.map((project) => <option key={project.id} value={project.project_key}>{project.name}</option>)}</select></label>
      <label>상태 필터<select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value, page: 1 })}>
        <option value="">전체 상태</option>{FEEDBACK_STATUSES.map((status) => <option key={status} value={status}>{statuses[status]}</option>)}
      </select></label>
      <label>유형 필터<select value={filters.kind} onChange={(event) => setFilters({ ...filters, kind: event.target.value, page: 1 })}>
        <option value="">전체 유형</option>{FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind}>{kinds[kind]}</option>)}
      </select></label>
      <label>담당자 필터<select value={filters.assignee_id} onChange={(event) => setFilters({ ...filters, assignee_id: event.target.value, page: 1 })}>
        <option value="">전체 담당자</option><option value="unassigned">미배정</option>{members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
      </select></label>
      <form className="search" onSubmit={(event) => { event.preventDefault(); setFilters({ ...filters, q: search.trim(), page: 1 }); }}>
        <label>검색<input type="search" placeholder="피드백 검색" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={160} /></label><button>검색</button>
      </form>
      <button type="button" onClick={() => { setReload((value) => value + 1); setDetailReload((value) => value + 1); }}>새로고침</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <details className="new-feedback"><summary>새 피드백</summary>
      <form key={projectKey} onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        setCreating(true); setError('');
        try {
          const record = await api<FeedbackRecord>('/feedback', { method: 'POST', body: JSON.stringify({
            project_key: projectKey, kind: data.get('kind'), title: data.get('title'), content: data.get('content'),
            context: { path: location.pathname, viewport: { width: innerWidth, height: innerHeight }, scroll: { x: Math.round(scrollX), y: Math.round(scrollY) } },
            client_submission_id: submissionId
          }) });
          form.reset(); form.closest('details')?.removeAttribute('open');
          setSubmissionId(crypto.randomUUID()); setSelectedId(record.id); setReload((value) => value + 1);
        } catch (reason) { setError(reason instanceof Error ? reason.message : '피드백 접수 실패'); }
        finally { setCreating(false); }
      }}>
        <label>피드백 유형<select name="kind">{FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind}>{kinds[kind]}</option>)}</select></label>
        <label>제목<input name="title" maxLength={160} required /></label>
        <label>내용<textarea name="content" maxLength={10_000} required rows={4} /></label>
        <button disabled={creating || saving}>{creating ? '접수 중…' : '피드백 접수'}</button>
      </form>
    </details>
    <div className={`feedback-columns${!list.items.length && !selectedId ? ' no-results' : ''}`}>
      <section aria-label="피드백 목록" aria-busy={loading}>
        <div className="list-heading"><h2>피드백 <small>{list.total}건</small></h2>
          {filtered && <button type="button" onClick={() => { setFilters(initialFilters); setSearch(''); }}>필터 초기화</button>}
        </div>
        {loading ? <p role="status">조회 중…</p> : !list.items.length ? <div className="board-empty">
          <svg viewBox="0 0 80 64" width="80" height="64" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M9 34 18 12H62L71 34V54H9Z M9 34H29L34 41H46L51 34H71"/>
            <path d="M25 26V5H55V26M32 13H48M32 20H43" fill="var(--paper)" stroke="var(--accent)"/>
          </svg>
          <strong>{filtered ? '조건에 맞는 피드백이 없습니다.' : '아직 접수된 피드백이 없습니다.'}</strong>
          <span>{filtered ? '검색어나 필터를 변경해 보세요.' : '새 피드백을 눌러 첫 번째 문제나 제안을 남겨 보세요.'}</span>
        </div> :
          <ul className="feedback-list">{list.items.map((record) => <li key={record.id}>
            <button type="button" disabled={creating || saving} aria-pressed={selectedId === record.id} onClick={() => setSelectedId(record.id)}>
              <strong>{record.title}</strong><span><b>{statuses[record.status]}</b> · {kinds[record.kind]}{record.context.source === 'native' ? ' · 네이티브' : ''}</span>
              <span>{record.assignee_name ?? '미배정'} · {new Date(record.created_at).toLocaleString()}</span>
            </button>
          </li>)}</ul>}
        {(list.total > list.limit || filters.page > 1) && <div className="pagination">
          <button disabled={loading || filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>이전</button>
          <span>{filters.page} 페이지</span>
          <button disabled={loading || filters.page * list.limit >= list.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>다음</button>
        </div>}
      </section>
      <section aria-label="피드백 상세" className="feedback-detail">
        {!selectedId ? <p>피드백을 선택해 주세요.</p> : !detail ? <p role="status">상세 조회 중…</p> : <>
          <h2>{detail.title}</h2><p className="feedback-status">{kinds[detail.kind]} · {statuses[detail.status]}</p>
          <p>의뢰자: {detail.requester_name} · 담당자: {detail.assignee_name ?? '미배정'}</p>
          <p className="feedback-content">{detail.content}</p>
          <dl>{detail.context.source === 'native' ? <><dt>접수 출처</dt><dd>네이티브</dd><dt>실행 환경</dt><dd>{[detail.context.environment?.os, detail.context.environment?.architecture, detail.context.environment?.runtime].filter(Boolean).join(' · ')}</dd></> :
            <><dt>화면 경로</dt><dd>{detail.context.path ?? '기록 없음'}</dd><dt>화면 ID</dt><dd>{detail.context.screen_id ?? '기록 없음'}</dd></>}
            <dt>앱 버전</dt><dd>{detail.context.app_version ?? '기록 없음'}</dd></dl>
          <EvidenceViewer key={detail.id} detail={detail} />
          <Discussion key={`discussion-${detail.id}`} feedback={detail} members={members} focus={notification?.feedback_id === detail.id ? notification : null} />
          {isAdmin && <form className="assignment-form" onSubmit={async (event) => {
            event.preventDefault(); setSaving(true); setError('');
            try {
              const record = await api<FeedbackRecord>(`/feedback/${detail.id}`, { method: 'PATCH', body: JSON.stringify({
                expected_version: detail.version,
                status: editStatus === detail.status ? undefined : editStatus,
                assignee_id: editAssignee === (detail.assignee_id ?? '') ? undefined : editAssignee || null
              }) });
              setDetail({ ...detail, ...record }); setEditStatus(record.status); setEditAssignee(record.assignee_id ?? ''); setReload((value) => value + 1);
            } catch (reason) { setError(reason instanceof Error ? reason.message : '변경 저장 실패'); }
            finally { setSaving(false); }
          }}>
            <label>처리 상태<select value={editStatus} disabled={saving || creating} onChange={(event) => setEditStatus(event.target.value as FeedbackStatus)}>
              {FEEDBACK_STATUSES.map((status) => <option key={status} value={status} disabled={status !== detail.status && !FEEDBACK_TRANSITIONS[detail.status].includes(status)}>{statuses[status]}</option>)}
            </select></label>
            <label>담당자 지정<select value={editAssignee} disabled={saving || creating} onChange={(event) => setEditAssignee(event.target.value)}>
              <option value="">미배정</option>{members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
            </select></label>
            <button disabled={creating || saving || (editStatus === detail.status && editAssignee === (detail.assignee_id ?? ''))}>{saving ? '저장 중…' : '변경 저장'}</button>
          </form>}
          {detail.requester_id === session.user.id && ['done', 'hold'].includes(detail.status) && <form className="re-request-form" onSubmit={async (event) => {
            event.preventDefault(); const data = new FormData(event.currentTarget); setSaving(true); setError('');
            try { const record = await api<FeedbackRecord>(`/feedback/${detail.id}/re-request`, { method: 'POST', body: JSON.stringify({ expected_version: detail.version, content: data.get('content') }) });
              setDetail({ ...detail, ...record }); setEditStatus(record.status); setReload((value) => value + 1);
            } catch (reason) { setError(reason instanceof Error ? reason.message : '재요청 실패'); } finally { setSaving(false); }
          }}><label>재요청 내용 (선택)<textarea name="content" maxLength={5000} disabled={saving} /></label><button disabled={saving}>재요청</button></form>}
        </>}
      </section>
    </div>
  </section>;
}
