import { useEffect, useState } from 'react';
import type { FeedbackNotification } from '@feedback-hub/contracts';
import { api, ApiError, errorMessage, type Session } from './api';
import { FeedbackBoard } from './FeedbackBoard';
import { Login } from './Login';
import { NotificationBell } from './NotificationBell';
import { ProjectDashboard } from './ProjectDashboard';
import { Icon, IconButton, Toaster, toast } from './ui';

const currentView = () => location.hash === '#projects' ? 'projects' : 'feedback';

export function App() {
  const [session, setSession] = useState<Session | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [view, setView] = useState(currentView), [projectKey, setProjectKey] = useState(''), [notification, setNotification] = useState<FeedbackNotification | null>(null);
  const [folded, setFolded] = useState(() => localStorage.getItem('hub:sidebar') === 'folded'), [leaving, setLeaving] = useState(false);

  const start = (next: Session | null, message = '') => { setSession(next); setError(message); setProjectKey(''); setNotification(null); };
  useEffect(() => {
    const controller = new AbortController();
    api<Session>('/auth/me', { signal: controller.signal }).then((value) => { setSession(value); setLoading(false); }, (reason) => {
      if (controller.signal.aborted) return;
      if (!(reason instanceof ApiError && reason.status === 401)) setError(errorMessage(reason));
      setLoading(false);
    });
    const update = () => setView(currentView());
    window.addEventListener('hashchange', update);
    return () => { controller.abort(); window.removeEventListener('hashchange', update); };
  }, []);
  const signedIn = Boolean(session);
  useEffect(() => {
    if (!signedIn) return;
    const expire = () => start(null, '세션이 만료되었습니다. 다시 로그인해 주세요.');
    window.addEventListener('hub:session-expired', expire);
    return () => window.removeEventListener('hub:session-expired', expire);
  }, [signedIn]);

  if (loading) return <main className="login" aria-busy="true"><span className="sr" role="status">로그인 상태 확인 중</span></main>;
  if (!session) return <Login error={error} onLogin={start} />;

  const project = session.projects.find((item) => item.project_key === projectKey) ?? session.projects[0];
  const openBoard = (key: string, item: FeedbackNotification | null = null) => { setProjectKey(key); setNotification(item); location.hash = 'feedback'; };
  const logout = async () => {
    setLeaving(true);
    try { await api('/auth/logout', { method: 'POST' }); start(null); }
    catch (reason) { if (!(reason instanceof ApiError && reason.status === 401)) toast(errorMessage(reason), true); }
    finally { setLeaving(false); }
  };
  return <div className={`layout${folded ? ' folded' : ''}`}>
    <button type="button" className="skip-main" onClick={() => document.querySelector('main')?.focus()}>본문으로 이동</button>
    <aside className="sidebar">
      <div className="brand"><span>Feedback Hub</span><IconButton icon="side" label={folded ? '메뉴 펴기' : '메뉴 접기'} aria-expanded={!folded} onClick={() => { localStorage.setItem('hub:sidebar', folded ? '' : 'folded'); setFolded(!folded); }} /></div>
      <nav aria-label="관리 메뉴">
        <a href="#feedback" aria-label="피드백" aria-current={view === 'feedback' ? 'page' : undefined}><Icon name="feedback" /><span>피드백</span></a>
        {!!session.projects.length && <ul aria-label="내 프로젝트">{session.projects.map((item) => <li key={item.id}>
          <button type="button" aria-pressed={view === 'feedback' && item === project} onClick={() => openBoard(item.project_key)}>{item.name}</button></li>)}</ul>}
        <a href="#projects" aria-label="프로젝트" aria-current={view === 'projects' ? 'page' : undefined}><Icon name="projects" /><span>프로젝트</span></a>
      </nav>
      <div className="account"><span>{session.user.display_name}</span><IconButton icon="logout" label="로그아웃" data-action="logout" disabled={leaving} onClick={logout} /></div>
    </aside>
    <header className="topbar">
      <h1>{view === 'projects' ? <b>프로젝트</b> : <><span>피드백</span>{project && <><i aria-hidden="true">›</i><b>{project.name}</b></>}</>}</h1>
      {view === 'feedback' && project && <select className="mobile-project" aria-label="프로젝트" value={project.project_key} onChange={(event) => openBoard(event.target.value)}>
        {session.projects.map((item) => <option key={item.id} value={item.project_key}>{item.name}</option>)}</select>}
      <NotificationBell onSelect={(item) => openBoard(item.project_key, item)} />
    </header>
    <main tabIndex={-1}>
      {view === 'projects' ? <ProjectDashboard session={session} onRefresh={async () => setSession(await api<Session>('/auth/me'))} onView={openBoard} />
        : project ? <FeedbackBoard key={project.id} session={session} project={project} notification={notification?.project_key === project.project_key ? notification : null} />
          : <p className="empty">소속 프로젝트가 없습니다. 프로젝트 관리자에게 문의해 주세요.</p>}
    </main>
    <Toaster />
  </div>;
}
