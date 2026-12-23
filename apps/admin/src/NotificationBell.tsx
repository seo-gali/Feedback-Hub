import { useEffect, useRef, useState } from 'react';
import type { FeedbackNotification, NotificationList } from '@feedback-hub/contracts';
import { api } from './api';

const labels = { mention: '멘션', comment: '담당 피드백 댓글', reply: '공개 답변', assigned: '담당자 지정', re_requested: '재요청' };

export function NotificationBell({ onSelect }: { onSelect: (item: FeedbackNotification) => void }) {
  const [open, setOpen] = useState(false), [count, setCount] = useState<number | null>(null);
  const [filter, setFilter] = useState('all'), [page, setPage] = useState(1), [reload, setReload] = useState(0);
  const [list, setList] = useState<NotificationList | null>(null), [error, setError] = useState('');
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const actions = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); actions.current = controller;
    api<{ count: number }>('/notifications/unread-count', { signal: controller.signal }).then((value) => { if (!controller.signal.aborted) setCount(value.count); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '알림 조회 실패'); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController(); setLoading(true); setError('');
    Promise.all([api<NotificationList>(`/notifications?filter=${filter}&page=${page}`, { signal: controller.signal }), api<{ count: number }>('/notifications/unread-count', { signal: controller.signal })])
      .then(([value, unread]) => { if (!controller.signal.aborted) { setList(value); setCount(unread.count); } })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '알림 조회 실패'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, filter, page, reload]);
  return <div className="notification-bell" onKeyDown={event => {
    if (open && event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
  }}>
    <button type="button" ref={trigger} data-action="notifications" aria-controls={open ? "hub-notifications" : undefined} aria-expanded={open} onClick={() => setOpen((value) => !value)}>알림{count === null ? '' : ` ${count}`}</button>
    {open && <section id="hub-notifications" className="notification-panel" aria-label="내 알림">
      <h2>내 알림</h2>
      <div className="notification-controls">{([['all', '전체'], ['assigned', '내 담당'], ['mentions', '멘션'], ['unread', '미확인']] as const).map(([value, label]) =>
        <button type="button" key={value} disabled={busy} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>{label}</button>)}
        <button type="button" disabled={busy || loading} onClick={() => setReload((value) => value + 1)}>알림 새로고침</button>
        <button type="button" disabled={busy || loading} onClick={async () => {
          setBusy(true); setError(''); const signal = actions.current?.signal;
          try { await api('/notifications/read-all', { method: 'PATCH', signal }); if (!signal?.aborted) setReload((value) => value + 1); }
          catch (reason) { if (!signal?.aborted) setError(reason instanceof Error ? reason.message : '읽음 처리 실패'); }
          finally { if (!signal?.aborted) setBusy(false); }
        }}>모두 읽음</button>
      </div>
      {error && <p role="alert">{error}</p>}{loading && <p role="status">알림 조회 중…</p>}
      {list && !list.items.length && <p>표시할 알림이 없습니다.</p>}
      <ul>{list?.items.map((item) => <li key={item.id}><button type="button" className={item.read_at ? 'read' : 'unread'} disabled={busy || loading} onClick={async () => {
        setBusy(true); setError(''); const signal = actions.current?.signal;
        try {
          await api(`/notifications/${item.id}/read`, { method: 'PATCH', signal }); if (signal?.aborted) return;
          onSelect(item); setOpen(false);
          const unread = await api<{ count: number }>('/notifications/unread-count', { signal }); if (!signal?.aborted) setCount(unread.count);
        } catch (reason) { if (!signal?.aborted) setError(reason instanceof Error ? reason.message : '알림 열기 실패'); }
        finally { if (!signal?.aborted) setBusy(false); }
      }}><strong>{labels[item.type]} · {item.feedback_title}</strong><span>{item.comment_preview ?? item.actor_name ?? '처리 이력'}</span><time>{new Date(item.created_at).toLocaleString()}</time></button></li>)}</ul>
      {list && <div className="pagination"><button type="button" disabled={busy || loading || list.page <= 1} onClick={() => setPage((value) => value - 1)}>이전 알림</button>
        <span>{list.page} 페이지 · {list.total}개</span><button type="button" disabled={busy || loading || list.page * list.limit >= list.total} onClick={() => setPage((value) => value + 1)}>다음 알림</button></div>}
    </section>}
  </div>;
}
