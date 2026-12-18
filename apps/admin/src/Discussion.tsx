import { useEffect, useRef, useState } from 'react';
import { feedbackEventLabel, type FeedbackDetail, type FeedbackDiscussion, type FeedbackNotification } from '@feedback-hub/contracts';
import { api } from './api';

interface Member { id: string; display_name: string }

export function Discussion({ feedback, members, focus }: { feedback: FeedbackDetail; members: Member[]; focus: FeedbackNotification | null }) {
  const [thread, setThread] = useState<FeedbackDiscussion | null>(null);
  const [page, setPage] = useState<number | undefined>();
  const [reload, setReload] = useState(0);
  const [internal, setInternal] = useState(false);
  const [composerInternal, setComposerInternal] = useState(false);
  const [content, setContent] = useState('');
  const [query, setQuery] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const pendingComment = useRef<{ body: string; key: string } | null>(null);
  const label = (member: Member) => `${member.display_name} (${member.id.slice(0, 8)})`;
  const listId = `mentions-${feedback.id}`;
  const chooseTab = (next: boolean) => { setInternal(next); if (!content.trim() && !mentions.length) setComposerInternal(next); };
  useEffect(() => { setPage(undefined); }, [focus]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    const query = page ? `?page=${page}` : focus?.comment_id ? `?focus_comment_id=${focus.comment_id}` : '';
    api<FeedbackDiscussion>(`/feedback/${feedback.id}/comments${query}`, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setThread(value); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '대화 조회 실패'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [feedback.id, feedback.version, page, reload, focus]);
  useEffect(() => {
    const comment = focus?.comment_id ? thread?.items.find((item) => item.id === focus.comment_id) : null;
    if (!comment) return;
    if (internal !== (comment.visibility === 'internal')) { chooseTab(comment.visibility === 'internal'); return; }
    const frame = requestAnimationFrame(() => document.getElementById(`comment-${comment.id}`)?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [thread, focus, internal]);
  const entries = thread ? [...thread.items.filter((comment) => (comment.visibility === 'internal') === internal).map((comment) => ({ id: comment.id, at: comment.created_at, comment })),
    ...(!internal ? thread.events.map((event) => ({ id: event.id, at: event.created_at, event })) : [])]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)) : [];

  return <section className="discussion" aria-label="댓글 대화">
    <h3>댓글과 처리 이력</h3>
    <div className="discussion-tabs">
      <button type="button" aria-pressed={!internal} onClick={() => chooseTab(false)}>공개 대화</button>
      <button type="button" aria-pressed={internal} onClick={() => chooseTab(true)}>내부 메모</button>
      <button type="button" disabled={loading} onClick={() => setReload((value) => value + 1)}>대화 새로고침</button>
    </div>
    {internal && <p>프로젝트 내부 구성원만 열람할 수 있습니다. 의뢰자에게는 공개되지 않습니다.</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">대화 조회 중…</p>}
    <div className="conversation">{entries.map((entry) => 'event' in entry ? <p className="system-event" key={entry.id}>
      {feedbackEventLabel(entry.event)}<time>{new Date(entry.at).toLocaleString()}</time>
    </p> : <article key={entry.id} id={`comment-${entry.id}`} className={`comment ${entry.comment.author_kind}${focus?.comment_id === entry.id ? ' focused' : ''}`}>
      <p><strong>{entry.comment.author_name}</strong> · {entry.comment.author_kind === 'requester' ? '의뢰자' : '내부 참여자'}</p>
      <p className="comment-content">{entry.comment.content}</p>
      {!!entry.comment.mentions.length && <p className="mentions">멘션: {entry.comment.mentions.map((user) => user.display_name).join(', ')}</p>}
      <time>{new Date(entry.at).toLocaleString()}</time>
    </article>)}</div>
    {!loading && !entries.length && <p>표시할 대화가 없습니다.</p>}
    {thread && <div className="pagination">
      <button type="button" disabled={loading || thread.page <= 1} onClick={() => setPage(thread.page - 1)}>이전 대화</button>
      <span>{thread.page} 페이지 · 댓글 {thread.total}개</span>
      <button type="button" disabled={loading || thread.page * thread.limit >= thread.total} onClick={() => setPage(thread.page + 1)}>다음 대화</button>
    </div>}
    <form className="comment-form" onSubmit={async (event) => {
      event.preventDefault(); if (posting || !content.trim()) return;
      setPosting(true); setError('');
      try {
        const body = JSON.stringify({ feedback_id: feedback.id, content, visibility: composerInternal ? 'internal' : 'public', mentioned_user_ids: [...mentions].sort() });
        if (pendingComment.current?.body !== body) pendingComment.current = { body, key: crypto.randomUUID() };
        await api(`/feedback/${feedback.id}/comments`, { method: 'POST', body: JSON.stringify({ content, visibility: composerInternal ? 'internal' : 'public', mentioned_user_ids: mentions, client_submission_id: pendingComment.current.key }) });
        pendingComment.current = null;
        setInternal(composerInternal);
        setContent(''); setMentions([]); setQuery(''); setPage(undefined); setReload((value) => value + 1);
      } catch (reason) { setError(`${reason instanceof Error ? reason.message : '댓글 저장 실패'} 같은 내용으로 다시 등록하면 기존 댓글을 확인합니다.`); }
      finally { setPosting(false); }
    }}>
      {internal !== composerInternal && <p>작성 중인 내용은 {composerInternal ? '내부 메모' : '공개 댓글'}로 유지됩니다.</p>}
      <label>{composerInternal ? '내부 메모 내용' : '공개 댓글 내용'}<textarea name="comment-content" rows={4} maxLength={5000} required disabled={posting} value={content} onChange={(event) => {
        setContent(event.target.value); const match = /@([^\s@]*)$/.exec(event.target.value); if (match) setQuery(match[1]);
      }} /></label>
      <label>멘션 대상<input name="mention-query" list={listId} value={query} disabled={posting} onChange={(event) => setQuery(event.target.value)} autoComplete="off" /></label>
      <datalist id={listId}>{members.filter((member) => !mentions.includes(member.id)).map((member) => <option key={member.id} value={label(member)} />)}</datalist>
      <button type="button" disabled={posting} onClick={() => {
        const member = members.find((value) => label(value) === query);
        if (!member) { setError('프로젝트 구성원 목록에서 멘션 대상을 선택해 주세요.'); return; }
        setMentions((values) => [...new Set([...values, member.id])]);
        setContent((value) => `${value.replace(/@([^\s@]*)$/, '').trimEnd()} @${member.display_name} `); setQuery('');
      }}>멘션 추가</button>
      {!!mentions.length && <ul className="selected-mentions">{mentions.map((id) => <li key={id}>
        {members.find((member) => member.id === id)?.display_name ?? '선택한 사용자'}{' '}
        <button type="button" aria-label="멘션 제외" disabled={posting} onClick={() => setMentions((values) => values.filter((value) => value !== id))}>제외</button>
      </li>)}</ul>}
      <button disabled={posting}>{posting ? '저장 중…' : composerInternal ? '내부 메모 저장' : '공개 댓글 등록'}</button>
    </form>
  </section>;
}
