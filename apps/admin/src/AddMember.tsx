import { useState } from 'react';
import { errorMessage, post } from './api';

export function AddMember({ projectKey }: { projectKey: string }) {
  const [create, setCreate] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  return <details><summary>구성원 추가</summary>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      setBusy(true); setMessage('');
      try { await post(`/projects/${encodeURIComponent(projectKey)}/members`, Object.fromEntries(new FormData(form))); form.reset(); setCreate(false); setMessage('구성원을 추가했습니다.'); }
      catch (reason) { setMessage(errorMessage(reason)); }
      finally { setBusy(false); }
    }}>
      <label>계정 선택<select value={create ? 'new' : 'existing'} disabled={busy} onChange={(event) => { setCreate(event.target.value === 'new'); setMessage(''); }}><option value="existing">기존 계정</option><option value="new">새 계정</option></select></label>
      <label>로그인 이름<input name="login_name" required autoComplete="off" maxLength={120} /></label>
      {create && <><label>표시 이름<input name="display_name" required maxLength={120} /></label>
        <label>비밀번호 (12~128자)<input type="password" autoComplete="new-password" required name="password" minLength={12} maxLength={128} /></label></>}
      <button className="primary" disabled={busy} aria-busy={busy}>일반 구성원으로 추가</button><span role="status">{message}</span>
    </form></details>;
}
