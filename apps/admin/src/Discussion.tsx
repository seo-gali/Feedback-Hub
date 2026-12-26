import { useEffect, useRef, useState } from 'react';
import { conversationEntries, feedbackEventLabel, formatDateTime, type FeedbackComment, type FeedbackDetail, type FeedbackDiscussion, type FeedbackNotification, type FeedbackVisibility } from '@feedback-hub/contracts';
import { errorMessage, post, type Member } from './api';
import { MentionInput, mentionedIds } from './MentionInput';
import { IconButton, Pager, Segmented } from './ui';
import { useQuery } from './useQuery';

export function Discussion({ feedback, members, focus, revision }: { feedback: FeedbackDetail; members: Member[]; focus: FeedbackNotification | null; revision: number }) {
  const [page, setPage] = useState(0), [visibility, setVisibility] = useState<FeedbackVisibility>('public'), [target, setTarget] = useState<FeedbackVisibility>('public');
  const [content, setContent] = useState(''), [picked, setPicked] = useState<string[]>([]), [pending, setPending] = useState(''), [error, setError] = useState('');
  const submission = useRef<{ body: string; key: string } | null>(null), conversation = useRef<HTMLDivElement>(null);
  const focusId = focus?.comment_id ?? null, query = page ? `?page=${page}` : focusId ? `?focus_comment_id=${focusId}` : '';
  const thread = useQuery<FeedbackDiscussion>(`/feedback/${feedback.id}/comments${query}`, feedback.id, revision);
  const choose = (next: FeedbackVisibility) => { setVisibility(next); if (!content.trim()) setTarget(next); };

  const entries = thread.data && conversationEntries(thread.data, visibility);

  useEffect(() => setPage(0), [focus]);
  useEffect(() => {
    const comment = thread.data?.items.find((item) => item.id === focusId);
    if (comment) choose(comment.visibility);
  }, [thread.data === undefined, focus]);
  useEffect(() => { if (focusId && thread.data) document.getElementById(`comment-${focusId}`)?.scrollIntoView({ block: 'center' }); }, [thread.data === undefined, focusId, visibility]);
  useEffect(() => { if (pending) conversation.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }, [pending]);

  const submit = async () => {
    if (pending || !content.trim()) return;
    const body = { content, visibility: target, mentioned_user_ids: mentionedIds(content, picked, members) }, key = JSON.stringify([feedback.id, body]);
    if (submission.current?.body !== key) submission.current = { body: key, key: crypto.randomUUID() };
    setPending(content); setContent(''); setVisibility(target); setError('');
    try {
      const saved = await post<FeedbackComment>(`/feedback/${feedback.id}/comments`, { ...body, client_submission_id: submission.current.key });
      submission.current = null; setPicked([]);
      thread.mutate((value) => ({ ...value, total: value.total + 1, items: [...value.items.filter((item) => item.id !== saved.id), saved] }));
      setPage(0); thread.reload();
    } catch (reason) { setContent((value) => value || content); setError(errorMessage(reason)); }
    finally { setPending(''); }
  };

  return <section className="discussion" aria-label="댓글 대화">
    <div className="discussion-tabs">
      <Segmented label="대화 종류" value={visibility} onChange={choose} options={[['public', '공개 대화'], ['internal', '내부 메모']]} />
      <IconButton icon="refresh" label="대화 새로고침" disabled={thread.loading} onClick={thread.reload} />
    </div>
    <div className="conversation" role="log" aria-label={visibility === 'internal' ? '내부 메모' : '공개 대화'} aria-busy={thread.loading} ref={conversation}>
      {!thread.data && thread.loading && <><div className="skeleton bubble" /><div className="skeleton bubble own" /></>}
      {entries?.length === 0 && !pending && <p className="empty">{visibility === 'internal' ? '내부 메모가 없습니다.' : '대화가 없습니다.'}</p>}
      {entries?.map(({ id, at, comment, event }) => event
        ? <p className="system-event" key={id}>{feedbackEventLabel(event)} <time dateTime={at}>{formatDateTime(at)}</time></p>
        : <article key={id} id={`comment-${id}`} className={`comment ${comment.author_kind}${id === focusId ? ' focused' : ''}`}>
          <strong>{comment.author_name}{comment.author_kind === 'requester' && ' · 의뢰자'}</strong><p>{comment.content}</p><time dateTime={at}>{formatDateTime(at)}</time></article>)}
      {pending && <div className="comment-pending" aria-hidden="true"><p>{pending}</p></div>}
    </div>
    {thread.error && <p role="alert">{thread.error}</p>}
    {thread.data && thread.data.total > thread.data.limit && <Pager value={thread.data} unit="개" label="대화" disabled={thread.loading} onPage={setPage} />}
    <form className="comment-form" data-visibility={target} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <MentionInput label={target === 'internal' ? '내부 메모 (의뢰자 비공개)' : '공개 댓글'} name="comment-content" value={content} members={members} onChange={(value) => { setContent(value); if (!value.trim()) setTarget(visibility); }} onPick={(id) => setPicked((value) => [...new Set([...value, id])])} onSubmit={submit} />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={Boolean(pending) || !content.trim()}>{target === 'internal' ? '내부 메모 저장' : '공개 댓글 등록'}</button>
    </form>
  </section>;
}
