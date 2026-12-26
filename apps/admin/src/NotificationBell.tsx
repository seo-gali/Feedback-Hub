import { useEffect, useRef, useState } from 'react';
import { formatDateTime, type FeedbackNotification, type NotificationList } from '@feedback-hub/contracts';
import { errorMessage, post } from './api';
import { Icon, IconButton, Pager, Segmented, Skeleton, toast, useLinger } from './ui';
import { useQuery } from './useQuery';

const labels = { mention: '멘션', comment: '담당 피드백 댓글', reply: '공개 답변', assigned: '담당자 지정', re_requested: '재요청' };
const filters = [['all', '전체'], ['assigned', '내 담당'], ['mentions', '멘션'], ['unread', '안 읽음']] as const;

export function NotificationBell({ onSelect }: { onSelect(item: FeedbackNotification): void }) {
  const [open, setOpen] = useState(false), [filter, setFilter] = useState<(typeof filters)[number][0]>('all'), [page, setPage] = useState(1);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const unread = useQuery<{ count: number }>('/notifications/unread-count', '', open), count = unread.data?.count ?? 0;
  const list = useQuery<NotificationList>(useLinger(open || null) ? `/notifications?filter=${filter}&page=${page}` : null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const read = async (path: string, change: (value: NotificationList) => NotificationList, left: number) => {
    list.mutate(change); unread.mutate(() => ({ count: left }));
    try { await post(path, {}, 'PATCH'); } catch (reason) { toast(errorMessage(reason), true); list.reload(); }
    unread.reload();
  };
  const now = () => new Date().toISOString();
  return <div className="notification-bell" ref={root} onKeyDown={(event) => { if (open && event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); } }}>
    <button type="button" ref={trigger} className="icon-button" data-action="notifications" aria-label={`알림 ${count}개`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name="bell" />{!!count && <span className="badge">{count > 99 ? '99+' : count}</span>}</button>
    <section className="notification-panel" aria-label="알림" hidden={!open}>
      <div className="notification-controls"><Segmented label="알림 조건" value={filter} onChange={(value) => { setFilter(value); setPage(1); }} options={filters} />
        <button type="button" className="quiet" disabled={!count} onClick={() => read('/notifications/read-all', (value) => ({ ...value, items: value.items.map((item) => ({ ...item, read_at: item.read_at ?? now() })) }), 0)}>모두 읽음</button>
        <IconButton icon="refresh" label="알림 새로고침" disabled={list.loading} onClick={() => { list.reload(); unread.reload(); }} /></div>
      {list.error && <p role="alert">{list.error}</p>}
      {!list.data && list.loading && <Skeleton count={4} className="row" />}
      {list.data?.items.length === 0 && <p className="empty">알림이 없습니다.</p>}
      <ul>{list.data?.items.map((item) => <li key={item.id}><button type="button" className={item.read_at ? 'read' : 'unread'} onClick={() => {
        setOpen(false); onSelect(item);
        if (!item.read_at) void read(`/notifications/${item.id}/read`, (value) => ({ ...value, items: value.items.map((other) => other.id === item.id ? { ...other, read_at: now() } : other) }), Math.max(0, count - 1));
      }}><small>{labels[item.type]}<time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></small><strong>{item.feedback_title}</strong><span>{item.comment_preview ?? item.actor_name}</span></button></li>)}</ul>
      {!!list.data?.total && <Pager value={list.data} unit="개" label="알림" disabled={list.loading} onPage={setPage} />}
    </section>
  </div>;
}
