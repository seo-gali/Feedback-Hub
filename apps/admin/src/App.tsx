import { useEffect, useState } from 'react';
import { api, ApiError, type Session } from './api';
import { FeedbackBoard } from './FeedbackBoard';
import { NotificationBell } from './NotificationBell';
import { ProjectDashboard } from './ProjectDashboard';
import type { FeedbackNotification } from '@feedback-hub/contracts';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notification, setNotification] = useState<FeedbackNotification | null>(null);
  const [view, setView] = useState(() => location.hash === '#projects' ? 'projects' : 'feedback');
  const [boardProject, setBoardProject] = useState('');

  useEffect(() => {
    let active = true;
    api<Session>('/auth/me').then((value) => { if (active) setSession(value); }).catch((reason) => {
      if (active && (!(reason instanceof ApiError) || reason.status !== 401)) setError(reason.message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const update = () => setView(location.hash === '#projects' ? 'projects' : 'feedback');
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    if (!session) return;
    const expire = () => {
      setSession(null); setBoardProject(''); setNotification(null);
      setError('세션이 만료되었습니다. 다시 로그인해 주세요.');
    };
    window.addEventListener('hub:session-expired', expire);
    return () => window.removeEventListener('hub:session-expired', expire);
  }, [session]);
  const openBoard = (key: string) => { setBoardProject(key); setView('feedback'); location.hash = 'feedback'; };

  if (loading) return <main><p role="status">로그인 상태 확인 중…</p></main>;
  if (!session) return <main className="login"><h1>Feedback Hub 로그인</h1>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setBusy(true); setError('');
      try {
        setVisible(false); setSession(await api<Session>('/auth/login', { method: 'POST', body: JSON.stringify({ login_name: data.get('login_name'), password: data.get('password') }) }));
        setNotification(null);
        setBoardProject('');
      } catch (reason) { setError(reason instanceof Error ? reason.message : '로그인 실패'); }
      finally { setBusy(false); }
    }}>
      <label>로그인 이름<input autoFocus name="login_name" autoComplete="username" maxLength={120} required /></label>
      <label>비밀번호<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" maxLength={128} required /></label>
      <label className="show-password"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} />비밀번호 표시</label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy ? '로그인 중…' : '로그인'}</button>
    </form>
  </main>;

  return (
    <div className="layout">
      <button type="button" className="skip-main" onClick={() => document.querySelector("main")?.focus()}>본문으로 이동</button>
      <header className="topbar">
        <span className="brand">Feedback Hub</span>
        <nav aria-label="관리 메뉴">
          <a className={view === 'projects' ? 'selected' : undefined} aria-current={view === 'projects' ? 'page' : undefined} href="#projects">프로젝트</a>
          <a className={view === 'feedback' ? 'selected' : undefined} aria-current={view === 'feedback' ? 'page' : undefined} href="#feedback">피드백 목록</a>
        </nav>
          <span className="account">{session.user.display_name}</span>
          <NotificationBell key={session.user.id} onSelect={(item) => { setNotification(item); openBoard(item.project_key); }} />
          <button data-action="logout" disabled={busy} onClick={async () => {
            setBusy(true); setError('');
            try { await api('/auth/logout', { method: 'POST' }); setSession(null); setNotification(null); }
            catch (reason) { if (reason instanceof ApiError && reason.status === 401) { setSession(null); setNotification(null); } setError(reason instanceof Error ? reason.message : '로그아웃 실패'); }
            finally { setBusy(false); }
          }}>로그아웃</button>
      </header>
      <main tabIndex={-1}>
        {view === 'projects' && <h1>프로젝트 관리</h1>}
        {error && <p role="alert">{error}</p>}
        {view === 'projects' ? <ProjectDashboard session={session} onRefresh={async () => setSession(await api<Session>('/auth/me'))}
          onView={(key) => { setNotification(null); openBoard(key); }} /> :
          <FeedbackBoard session={session} notification={notification} initialProjectKey={boardProject} />}
      </main>
    </div>
  );
}
