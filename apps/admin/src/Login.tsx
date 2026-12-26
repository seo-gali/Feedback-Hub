import { useState } from 'react';
import { errorMessage, post, type Session } from './api';
import { Icon } from './ui';

export function Login({ error, onLogin }: { error: string; onLogin(session: Session): void }) {
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(error);
  return <main className="login"><h1 className="brand">Feedback Hub</h1>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setBusy(true); setMessage('');
      try { onLogin(await post<Session>('/auth/login', { login_name: data.get('login_name'), password: data.get('password') })); }
      catch (reason) { setMessage(errorMessage(reason)); setBusy(false); }
    }}>
      <label>로그인 이름<input autoFocus name="login_name" autoComplete="username" maxLength={120} required /></label>
      <div className="password"><label>비밀번호<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" maxLength={128} required /></label>
        <label className="reveal"><input type="checkbox" aria-label="입력값 표시" checked={visible} onChange={(event) => setVisible(event.target.checked)} /><Icon name="eye" /></label></div>
      {message && <p role="alert">{message}</p>}
      <button className="primary" aria-busy={busy} disabled={busy}>로그인</button>
    </form>
  </main>;
}
