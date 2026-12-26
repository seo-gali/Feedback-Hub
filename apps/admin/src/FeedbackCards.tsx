import type { ReactNode } from 'react';
import { FEEDBACK_KIND_LABELS, FEEDBACK_STATUSES, FEEDBACK_STATUS_LABELS, type FeedbackListResponse, type FeedbackRecord, type FeedbackStatus } from '@feedback-hub/contracts';
import { startCardDrag } from './cardDrag';
import { Skeleton, StatusChip } from './ui';

const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' });
const optional: FeedbackStatus[] = ['re_requested'];

export function FeedbackCards({ list, loading, view, lane, selectedId, draggable, accepts, empty, onMove, onSelect }: {
  list?: FeedbackListResponse; loading: boolean; view: 'board' | 'list'; lane: FeedbackStatus | ''; selectedId: string | null; draggable: boolean; empty: ReactNode;
  accepts(record: FeedbackRecord, status: FeedbackStatus): boolean; onMove(record: FeedbackRecord, status: FeedbackStatus): boolean; onSelect(id: string): void;
}) {
  if (!list) return loading ? <div className={view === 'board' ? 'lanes' : 'feedback-list rows'} aria-busy="true"><span className="sr" role="status">피드백 불러오는 중</span>
    {view === 'board' ? [3, 2, 3, 1, 1].map((count, index) => <div className="lane" key={index}><Skeleton count={1} className="line" /><Skeleton count={count} className="card" /></div>) : <Skeleton count={8} className="row" />}</div> : null;
  if (!list.items.length) return <div className="empty">{empty}</div>;

  const cards = (items: FeedbackRecord[]) => <ul className={`feedback-list${view === 'list' ? ' rows' : ''}`}>{items.map((record) =>
    <li key={record.id} data-id={record.id} onPointerDown={draggable && view === 'board' ? (event) => startCardDrag(event.nativeEvent, event.currentTarget, {
      id: record.id, accepts: (status) => accepts(record, status), drop: (status) => onMove(record, status)
    }) : undefined}>
      <button type="button" className="card" aria-pressed={selectedId === record.id} onClick={() => onSelect(record.id)}>
        <span className="card-top"><span className="kind" data-kind={record.kind}>{FEEDBACK_KIND_LABELS[record.kind]}</span>{view === 'list' && <StatusChip status={record.status} />}</span>
        <strong>{record.title}</strong>
        <span className="card-foot"><span>{record.assignee_name ?? '미배정'}</span><time dateTime={record.created_at}>{date.format(new Date(record.created_at))}</time></span>
      </button>
    </li>)}</ul>;
  if (view === 'list') return cards(list.items);
  return <div className="lanes">{FEEDBACK_STATUSES.map((status) => {
    const items = list.items.filter((item) => item.status === status);
    if (!items.length && (lane || optional.includes(status))) return null;
    return <section className="lane" key={status} data-lane={status} aria-label={FEEDBACK_STATUS_LABELS[status]}>
      <h2><StatusChip status={status} /><span>{items.length}건</span></h2>{cards(items)}
    </section>;
  })}</div>;
}
