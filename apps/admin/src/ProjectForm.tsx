import { useState } from 'react';
import { PROJECT_TYPES, type DashboardProject, type ProjectProfile, type ProjectType } from '@feedback-hub/contracts';
import { errorMessage, post } from './api';
import { IconButton } from './ui';

export const projectTypes: Record<ProjectType, string> = { web: '웹', desktop: '데스크톱', cli: 'CLI', ai: 'AI' };
const lines = (value: FormDataEntryValue | null) => String(value ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export function ProjectForm({ project, onClose, onSaved }: { project: DashboardProject | null; onClose(): void; onSaved(key: string): void }) {
  const [workspaces, setWorkspaces] = useState(project?.workspaces ?? []), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const edit = (index: number, change: Partial<ProjectProfile['workspaces'][number]>) => setWorkspaces(workspaces.map((item, position) => position === index ? { ...item, ...change } : item));
  return <form className="project-form" onSubmit={async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget), key = project?.project_key ?? String(data.get('project_key'));
    const profile: ProjectProfile = { name: String(data.get('name')), description: String(data.get('description')).trim(), project_type: data.get('project_type') as ProjectType,
      repository_url: String(data.get('repository_url')) || null, technology_stack: lines(data.get('technology_stack')), ai_tools: lines(data.get('ai_tools')), workspaces };
    setBusy(true); setError('');
    try {
      await (project ? post(`/projects/${encodeURIComponent(key)}`, { ...profile, expected_version: project.profile_version }, 'PATCH') : post('/projects', { ...profile, project_key: key }));
      onSaved(key);
    } catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }}>
    <div className="dialog-body columns"><div>
      <label>프로젝트명<input name="name" defaultValue={project?.name} maxLength={160} required autoFocus /></label>
      {!project && <label>프로젝트 키 (영문 소문자, 숫자, 하이픈)<input name="project_key" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} /></label>}
      <label>프로젝트 유형<select name="project_type" defaultValue={project?.project_type ?? 'web'}>{PROJECT_TYPES.map((type) => <option key={type} value={type}>{projectTypes[type]}</option>)}</select></label>
      <label>설명<textarea name="description" defaultValue={project?.description} maxLength={2000} /></label>
      <label>Git 저장소 주소<input name="repository_url" maxLength={512} defaultValue={project?.repository_url ?? ''} /></label>
    </div><div>
      <label>기술 스택 (줄마다 하나)<textarea name="technology_stack" defaultValue={project?.technology_stack.join('\n')} /></label>
      <label>AI 개발 도구 (줄마다 하나)<textarea name="ai_tools" defaultValue={project?.ai_tools.join('\n')} /></label>
      <fieldset><legend>개발 환경</legend>{workspaces.map((workspace, index) => <div className="workspace-row" key={index}>
        <label>개발 PC<input value={workspace.computer} maxLength={120} required onChange={(event) => edit(index, { computer: event.target.value })} /></label>
        <label>로컬 디렉터리<input value={workspace.directory} maxLength={1024} required onChange={(event) => edit(index, { directory: event.target.value })} /></label>
        <IconButton icon="close" label={`개발 환경 ${index + 1} 제거`} onClick={() => setWorkspaces(workspaces.filter((_, position) => position !== index))} /></div>)}
        <button type="button" disabled={workspaces.length >= 20} onClick={() => setWorkspaces([...workspaces, { computer: '', directory: '' }])}>개발 환경 추가</button></fieldset>
    </div></div>
    <footer>{error && <p role="alert">{error}</p>}<button type="button" onClick={onClose}>취소</button><button className="primary" disabled={busy} aria-busy={busy}>프로젝트 저장</button></footer>
  </form>;
}
