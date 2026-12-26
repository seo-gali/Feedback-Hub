import { useState } from 'react';
import { FEEDBACK_STATUSES, FEEDBACK_STATUS_LABELS, formatDateTime, type DashboardProject, type DevelopmentSession } from '@feedback-hub/contracts';
import { errorMessage, type Session } from './api';
import { AddMember } from './AddMember';
import { ProjectForm, projectTypes } from './ProjectForm';
import { Dialog, Icon, IconButton, SearchField, SidePanel, Skeleton, StatusChip, toast, useLinger } from './ui';
import { useQuery } from './useQuery';

const total = (project: DashboardProject) => FEEDBACK_STATUSES.reduce((sum, status) => sum + (project.feedback_counts[status] ?? 0), 0);

function StatusBar({ project }: { project: DashboardProject }) {
  return <span className="status-bar" aria-hidden="true">{FEEDBACK_STATUSES.map((status) => !!project.feedback_counts[status] && <i key={status} data-state={status} style={{ flexGrow: project.feedback_counts[status] }} />)}</span>;
}

function ProjectPanel({ project, revision, onView, onEdit }: { project: DashboardProject; revision: number; onView(): void; onEdit(): void }) {
  const activity = useQuery<DevelopmentSession[]>(`/projects/${encodeURIComponent(project.project_key)}/development-sessions`, project.id, revision);
  const facts = [['유형', projectTypes[project.project_type]], ['프로젝트 키', project.project_key], ['기술 스택', project.technology_stack.join(', ')], ['AI 개발 도구', project.ai_tools.join(', ')], ['Git 저장소', project.repository_url]].filter(([, value]) => value);
  return <>
    {project.description && <p className="feedback-content">{project.description}</p>}
    <div className="panel-actions">{project.role === 'admin' && <button type="button" onClick={onEdit}>프로젝트 수정</button>}<button type="button" className="primary" onClick={onView}>피드백 보기</button></div>
    <StatusBar project={project} />
    <dl className="project-counts">{FEEDBACK_STATUSES.map((status) => <div key={status}><dt><StatusChip status={status} /></dt><dd>{project.feedback_counts[status] ?? 0}건</dd></div>)}</dl>
    <dl className="facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    {!!project.workspaces.length && <><h3>개발 환경</h3><dl className="facts">{project.workspaces.map(({ computer, directory }, index) => <div key={index}><dt>{computer}</dt><dd>{directory}</dd></div>)}</dl></>}
    {project.role === 'admin' && <AddMember key={project.id} projectKey={project.project_key} />}
    <h3>개발 활동</h3>
    {activity.error ? <p role="alert">{activity.error}</p> : !activity.data ? <Skeleton count={3} className="row" /> : !activity.data.length ? <p className="muted">개발 활동이 없습니다.</p> :
      <ul className="project-activity">{activity.data.map((entry) => <li key={`${entry.tool}-${entry.session_id}`}><strong>{[entry.tool, entry.model].filter(Boolean).join(' · ')}</strong><time dateTime={entry.activity_at}>{formatDateTime(entry.activity_at)}</time>
        <span>{entry.working_directory}</span><small>{entry.session_id}</small></li>)}</ul>}
  </>;
}

export function ProjectDashboard({ session, onView, onRefresh }: { session: Session; onView(key: string): void; onRefresh(): Promise<void> }) {
  const [search, setSearch] = useState(''), [revision, setRevision] = useState(0), [selectedKey, setSelectedKey] = useState<string | null>(null), [editing, setEditing] = useState<DashboardProject | 'new' | null>(null);
  const projects = useQuery<DashboardProject[]>(`/projects?${new URLSearchParams({ view: 'dashboard', ...(search ? { q: search } : {}) })}`, '', revision);
  const selected = useLinger(projects.data?.find((project) => project.project_key === selectedKey) ?? null);
  const open = Boolean(selectedKey && projects.data?.some((project) => project.project_key === selectedKey));
  const close = () => { document.querySelector<HTMLElement>(`[data-project="${selectedKey}"]`)?.focus({ preventScroll: true }); setSelectedKey(null); };
  return <section className="project-dashboard" data-panel={open ? '' : undefined}>
    <div className="filters" aria-busy={projects.loading}>
      <IconButton icon="refresh" label="새로고침" onClick={() => setRevision(revision + 1)} />
      <SearchField label="프로젝트 검색" value={search} onSearch={setSearch} />
      {session.projects.some((project) => project.role === 'admin') && <button type="button" className="primary" aria-label="프로젝트 등록" onClick={() => setEditing('new')}><Icon name="plus" /><span>프로젝트 등록</span></button>}
    </div>
    {projects.error && <p role="alert">{projects.error}</p>}
    <section aria-label="프로젝트 목록">
      {!projects.data && projects.loading ? <div className="project-list"><Skeleton count={6} className="card" /></div> : projects.data?.length === 0 ? <p className="empty">조건에 맞는 프로젝트가 없습니다.</p> :
        <ul className="project-list">{projects.data?.map((project) => <li key={project.id}><button type="button" className="card" data-project={project.project_key} aria-pressed={project.project_key === selectedKey} onClick={() => setSelectedKey(project.project_key)}>
          <span className="card-top"><span className="kind">{projectTypes[project.project_type]}</span><span>{total(project)}건</span></span>
          <strong>{project.name}</strong><StatusBar project={project} />
          <span className="card-foot"><span>{project.project_key}</span>{project.latest_activity_at && <time dateTime={project.latest_activity_at}>{formatDateTime(project.latest_activity_at)}</time>}</span></button></li>)}</ul>}
    </section>
    {projects.data && <div className="pager"><span>{projects.data.length ? 1 : 0}–{projects.data.length} / {projects.data.length}개</span></div>}
    <SidePanel open={open} className="project-detail" label="프로젝트 상세" onClose={close}>
      {selected && <><header><h2>{selected.name}</h2><IconButton icon="close" label="상세 닫기" onClick={close} /></header>
        <ProjectPanel key={selected.id} project={selected} revision={revision} onView={() => onView(selected.project_key)} onEdit={() => setEditing(selected)} /></>}
    </SidePanel>
    <Dialog open={Boolean(editing)} title={editing === 'new' ? '프로젝트 등록' : '프로젝트 수정'} size="large" guard onClose={() => setEditing(null)}>
      <ProjectForm project={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(key) => {
        setEditing(null); setSelectedKey(key); setSearch(''); setRevision((value) => value + 1); void onRefresh().catch((reason) => toast(errorMessage(reason), true));
      }} /></Dialog>
  </section>;
}
