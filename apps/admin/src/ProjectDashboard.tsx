import { useEffect, useState } from 'react';
import { FEEDBACK_STATUSES, FEEDBACK_STATUS_LABELS, PROJECT_TYPES, type DashboardProject, type DevelopmentSession, type ProjectProfile, type ProjectType } from '@feedback-hub/contracts';
import { api, type Session } from './api';

const labels: Record<ProjectType, string> = { web: '웹', desktop: '데스크톱', cli: 'CLI', ai: 'AI' };
const failure = (error: unknown) => error instanceof Error ? error.message : '프로젝트 요청에 실패했습니다.';
const lines = (value: FormDataEntryValue | null) => String(value ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

function ProjectForm({ project, onClose, onSaved }: {
  project: DashboardProject | null; onClose(): void; onSaved(key: string): Promise<void>;
}) {
  const [workspaces, setWorkspaces] = useState(project?.workspaces ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setWorkspace = (index: number, field: 'computer' | 'directory', value: string) =>
    setWorkspaces(workspaces.map((workspace, position) => position === index ? { ...workspace, [field]: value } : workspace));
  return <form className="project-form" onSubmit={async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const key = project?.project_key ?? String(data.get('project_key'));
    const profile: ProjectProfile = {
      name: String(data.get('name')), description: String(data.get('description')).trim(),
      project_type: data.get('project_type') as ProjectType, repository_url: String(data.get('repository_url')) || null,
      technology_stack: lines(data.get('technology_stack')), ai_tools: lines(data.get('ai_tools')), workspaces
    };
    setBusy(true); setError('');
    try {
      await api(project ? `/projects/${encodeURIComponent(key)}` : '/projects', {
        method: project ? 'PATCH' : 'POST', body: JSON.stringify({ ...profile, ...(project ? { expected_version: project.profile_version } : { project_key: key }) })
      });
      await onSaved(key);
    } catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  }}>
    <h2>{project ? '프로젝트 수정' : '프로젝트 등록'}</h2>
    {!project && <label>프로젝트 키<input name="project_key" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} /></label>}
    <label>프로젝트명<input name="name" defaultValue={project?.name} maxLength={160} required /></label>
    <label>설명<textarea name="description" defaultValue={project?.description} maxLength={2000} rows={3} /></label>
    <label>프로젝트 유형<select name="project_type" defaultValue={project?.project_type ?? 'web'}>{PROJECT_TYPES.map((type) => <option key={type} value={type}>{labels[type]}</option>)}</select></label>
    <label>Git 저장소 주소<input name="repository_url" maxLength={512} defaultValue={project?.repository_url ?? ''} /></label>
    <label>기술 스택 (줄마다 하나)<textarea name="technology_stack" defaultValue={project?.technology_stack.join('\n')} rows={2} /></label>
    <label>AI 개발 도구 (줄마다 하나)<textarea name="ai_tools" defaultValue={project?.ai_tools.join('\n')} rows={2} /></label>
    <fieldset><legend>개발 환경</legend>
      {workspaces.map((workspace, index) => <div className="workspace-row" key={index}>
        <label>개발 PC<input value={workspace.computer} maxLength={120} required onChange={(event) => setWorkspace(index, 'computer', event.target.value)} /></label>
        <label>로컬 디렉터리<input value={workspace.directory} maxLength={1024} required onChange={(event) => setWorkspace(index, 'directory', event.target.value)} /></label>
        <button type="button" aria-label={`개발 환경 ${index + 1} 제거`} onClick={() => setWorkspaces(workspaces.filter((_item, position) => position !== index))}>제거</button>
      </div>)}
      <button type="button" disabled={workspaces.length >= 20} onClick={() => setWorkspaces([...workspaces, { computer: '', directory: '' }])}>개발 환경 추가</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="evidence-actions"><button disabled={busy}>{busy ? '저장 중…' : '프로젝트 저장'}</button><button type="button" disabled={busy} onClick={onClose}>취소</button></div>
  </form>;
}

function AddMember({ projectKey }: { projectKey: string }) {
  const [create, setCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  return <details><summary>구성원 추가</summary>
    <form className="project-form" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      setSaving(true); setMessage('');
      try {
        await api('/projects/' + encodeURIComponent(projectKey) + '/members', {
          method: 'POST', body: JSON.stringify(Object.fromEntries(data))
        });
        form.reset(); setCreate(false); setMessage('구성원을 추가했습니다.');
      } catch (error) { setMessage(failure(error)); }
      finally { setSaving(false); }
    }}>
      <label>계정 선택<select value={create ? 'new' : 'existing'} disabled={saving} onChange={event => { setCreate(event.target.value === 'new'); setMessage(''); }}>
        <option value="existing">기존 계정</option><option value="new">새 계정</option>
      </select></label>
      <label>로그인 이름<input name="login_name" required autoComplete="off" maxLength={120} /></label>
      {create && <>
        <label>표시 이름<input name="display_name" required maxLength={120} /></label>
        <label>비밀번호 (12~128자)<input type="password" autoComplete="new-password" required name="password" minLength={12} maxLength={128} /></label>
      </>}
      <button className="primary" disabled={saving}>일반 구성원으로 추가</button>
      <span role="status">{message}</span>
    </form>
  </details>;
}

export function ProjectDashboard({ session, onView, onRefresh }: { session: Session; onView(key: string): void; onRefresh(): Promise<void> }) {
  const [projects, setProjects] = useState<DashboardProject[]>([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [selectedKey, setSelectedKey] = useState('');
  const [editing, setEditing] = useState<DashboardProject | 'new' | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const selected = projects.find((project) => project.project_key === selectedKey) ?? projects[0];
  const [activity, setActivity] = useState<{ key: string; sessions: DevelopmentSession[]; error?: string } | null>(null);
  const activeKey = selected?.project_key;

  useEffect(() => {
    const controller = new AbortController();
    const parameters = new URLSearchParams({ view: 'dashboard' });
    if (query) parameters.set('q', query);
    setLoading(true); setError('');
    api<DashboardProject[]>(`/projects?${parameters}`, { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setProjects(value);
    }).catch((reason) => { if (!controller.signal.aborted) { setProjects([]); setError(failure(reason)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, reload]);

  useEffect(() => {
    if (!activeKey) return;
    const controller = new AbortController();
    setActivity(null);
    api<DevelopmentSession[]>(`/projects/${encodeURIComponent(activeKey)}/development-sessions`, { signal: controller.signal }).then((sessions) => {
      if (!controller.signal.aborted) setActivity({ key: activeKey, sessions });
    }).catch((reason) => { if (!controller.signal.aborted) setActivity({ key: activeKey, sessions: [], error: failure(reason) }); });
    return () => controller.abort();
  }, [activeKey, reload]);

  return <section id="projects" className="project-dashboard">
    <div className="filters">
      <form className="search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); }}>
        <label>프로젝트 검색<input value={search} maxLength={160} onChange={(event) => setSearch(event.target.value)} /></label><button>검색</button>
      </form>
      <button type="button" onClick={() => setReload(reload + 1)}>새로고침</button>
      {session.projects.some((project) => project.role === 'admin') && <button className="primary" type="button" onClick={() => setEditing('new')}>프로젝트 등록</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="project-grid">
      <section aria-label="프로젝트 목록" aria-busy={loading}>
        <h2>프로젝트 <small>{projects.length}개</small></h2>
        {loading ? <p role="status">프로젝트 조회 중…</p> : projects.length ? <ul className="project-list">{projects.map((project) => <li key={project.id}>
          <button type="button" aria-pressed={selected?.id === project.id} onClick={() => { setSelectedKey(project.project_key); setEditing(null); }}>
            <strong>{project.name}</strong><span>{labels[project.project_type]} · {project.project_key}</span>
          </button>
        </li>)}</ul> : <p>조건에 맞는 소속 프로젝트가 없습니다.</p>}
      </section>
      {editing ? <ProjectForm key={editing === 'new' ? editing : editing.id} project={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async (key) => {
        setEditing(null); setSelectedKey(key); setQuery(''); setSearch(''); setReload((value) => value + 1);
        try { await onRefresh(); } catch (reason) { setError(failure(reason)); }
      }} /> : selected && <section className="project-detail" aria-label="프로젝트 상세">
        <div className="project-heading"><h2>{selected.name}</h2><div className="evidence-actions">
          <button type="button" onClick={() => onView(selected.project_key)}>피드백 보기</button>
          {selected.role === 'admin' && <button type="button" onClick={() => setEditing(selected)}>프로젝트 수정</button>}
        </div></div>
        {selected.description && <p className="feedback-content">{selected.description}</p>}
        {selected.role === 'admin' && <AddMember key={'member-' + selected.id} projectKey={selected.project_key} />}
        <h3>피드백 현황</h3><dl className="project-counts">{FEEDBACK_STATUSES.map((status) => <div key={status}>
          <dt>{FEEDBACK_STATUS_LABELS[status]}</dt><dd>{selected.feedback_counts[status] ?? 0}건</dd>
        </div>)}</dl>
        <details key={selected.id}><summary>기술 정보 및 개발 환경</summary>
        <dl><dt>유형</dt><dd>{labels[selected.project_type]}</dd><dt>기술 스택</dt><dd>{selected.technology_stack.join(', ') || '미등록'}</dd>
          <dt>Git 저장소</dt><dd>{selected.repository_url ?? '미등록'}</dd><dt>AI 개발 도구</dt><dd>{selected.ai_tools.join(', ') || '미등록'}</dd></dl>
        <h3>개발 환경</h3>
        {selected.workspaces.length ? <ul>{selected.workspaces.map(({ computer, directory }, index) => <li key={index}>{computer} · <code>{directory}</code></li>)}</ul> : <p>등록된 개발 환경이 없습니다.</p>}
        </details>
        <h3>최근 개발 활동</h3>
        {activity?.key !== activeKey ? <p role="status">개발 활동 조회 중…</p> : activity?.error ? <p role="alert">{activity.error}</p> : activity?.sessions.length ?
          <ul className="project-activity">{activity.sessions.map((entry, index) => <li key={index}>
            <strong>{entry.tool} · {entry.model ?? '모델 미확인'}</strong><time dateTime={entry.activity_at}>{new Date(entry.activity_at).toLocaleString('ko-KR')}</time>
            <span>세션 <code>{entry.session_id}</code></span><span>작업 디렉터리 <code>{entry.working_directory}</code></span>
          </li>)}</ul> : <p>기록된 개발 활동이 없습니다.</p>}
      </section>}
    </div>
  </section>;
}
