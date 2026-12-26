import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FEEDBACK_STATUS_LABELS, type FeedbackStatus } from '@feedback-hub/contracts';

const icons = {
  feedback: 'M4 5h16v11H9l-5 4z', projects: 'M3 7V5h6l2 2h10v12H3z', bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  side: 'M4 5h16v14H4zM10 5v14', search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M15.5 15.5 20 20', refresh: 'M19 9a7.5 7.5 0 1 0 .5 5M19.5 4v5h-5', close: 'm6 6 12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14', previous: 'm14 6-6 6 6 6', next: 'm10 6 6 6-6 6', board: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v11h-4z', list: 'M4 7h16M4 12h16M4 17h16', download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5'
};
export const Icon = ({ name }: { name: keyof typeof icons }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>;

export const IconButton = ({ icon, label, ...rest }: { icon: keyof typeof icons; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) =>
  <button type="button" aria-label={label} data-tip={label} {...rest} className={`icon-button ${rest.className ?? ''}`}><Icon name={icon} /></button>;

export const StatusChip = ({ status }: { status: FeedbackStatus }) => <span className="chip" data-state={status}>{FEEDBACK_STATUS_LABELS[status]}</span>;

export function Segmented<T extends string>({ label, value, options, onChange, children }: {
  label: string; value: T; options: readonly (readonly [T, ReactNode, string?])[]; onChange(value: T): void; children?: ReactNode;
}) {
  const style = { '--count': options.length, '--index': options.findIndex(([key]) => key === value) } as React.CSSProperties;
  return <div className="segmented" role="group" aria-label={label} style={style}>{options.map(([key, content, name]) =>
    <button type="button" key={key} aria-label={name} data-tip={name} aria-pressed={key === value} onClick={() => onChange(key)}>{content}</button>)}{children}</div>;
}

export function Tabs<T extends string>({ label, id, value, options, onChange }: { label: string; id: string; value: T; options: readonly (readonly [T, ReactNode])[]; onChange(value: T): void }) {
  return <div className="tabs" role="tablist" aria-label={label} onKeyDown={(event) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = options[(options.findIndex(([key]) => key === value) + step + options.length) % options.length][0];
    onChange(next); document.getElementById(`${id}-tab-${next}`)?.focus();
  }}>{options.map(([key, content]) => <button type="button" role="tab" key={key} id={`${id}-tab-${key}`} aria-controls={`${id}-${key}`} aria-selected={key === value} tabIndex={key === value ? 0 : -1} onClick={() => onChange(key)}>{content}</button>)}</div>;
}
export const TabPanel = ({ id, name, value, children }: { id: string; name: string; value: string; children: ReactNode }) =>
  <div role="tabpanel" id={`${id}-${name}`} aria-labelledby={`${id}-tab-${name}`} hidden={name !== value}>{children}</div>;

export function Pager({ value, unit, label = '페이지', disabled, onPage }: { value: { page: number; limit: number; total: number }; unit: string; label?: string; disabled?: boolean; onPage(page: number): void }) {
  const { page, limit, total } = value;
  return <div className="pager"><span>{total ? (page - 1) * limit + 1 : 0}–{Math.min(page * limit, total)} / {total}{unit}</span>
    <IconButton icon="previous" label={`이전 ${label}`} disabled={disabled || page <= 1} onClick={() => onPage(page - 1)} />
    <b>{page}</b>
    <IconButton icon="next" label={`다음 ${label}`} disabled={disabled || page * limit >= total} onClick={() => onPage(page + 1)} /></div>;
}

export function SearchField({ label, value, onSearch }: { label: string; value: string; onSearch(value: string): void }) {
  const [text, setText] = useState(value);
  const search = useRef(onSearch), sent = useRef(value);
  useEffect(() => { search.current = (next) => { sent.current = next; onSearch(next); }; });
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => search.current(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text, value]);
  return <div className="search"><Icon name="search" /><input type="search" aria-label={label} placeholder={label} maxLength={160} value={text}
    onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') search.current(text.trim()); }} /></div>;
}

export function useLinger<T>(value: T | null, duration = 220): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  useEffect(() => {
    if (value !== null || last === null) return;
    const timer = setTimeout(() => setLast(null), duration);
    return () => clearTimeout(timer);
  }, [value, last, duration]);
  return value ?? last;
}

interface DialogProps { open: boolean; title: string; size?: 'small' | 'medium' | 'large'; guard?: boolean; plain?: boolean; onClose(): void; children: ReactNode }
export function Dialog({ open, title, size = 'medium', guard, plain, onClose, children }: DialogProps) {
  const mounted = useLinger(open || null), element = useRef<HTMLDialogElement>(null), content = useRef(children), dirty = useRef(false), heading = useId();
  const session = useRef({ open: false, count: 0 });
  const [asking, setAsking] = useState(false);
  if (open) content.current = children;
  if (session.current.open !== open) session.current = { open, count: session.current.count + Number(open) };
  useEffect(() => {
    if (open) { dirty.current = false; if (!element.current?.open) element.current?.showModal(); } else element.current?.close();
  }, [open, mounted]);
  if (!mounted) return null;
  const close = () => { if (guard && dirty.current) setAsking(true); else onClose(); };
  return <dialog ref={element} className={`dialog ${size}${plain ? ' plain' : ''}`} aria-labelledby={heading} onInput={() => { dirty.current = true; }}
    onKeyDown={(event) => { if (event.key !== 'Escape' || event.nativeEvent.isComposing) return; event.preventDefault(); event.stopPropagation(); close(); }}
    onCancel={(event) => { event.preventDefault(); event.stopPropagation(); close(); }}
    onClick={(event) => { if (!guard && !plain && event.target === element.current) close(); }}>
    <div className="dialog-frame"><header><h2 id={heading}>{title}</h2>{!plain && <IconButton icon="close" label="닫기" onClick={close} />}</header><Fragment key={session.current.count}>{content.current}</Fragment></div>
    {guard && <Confirm open={asking} title="작성 중인 내용이 사라집니다." action="닫기" danger onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); onClose(); }} />}
  </dialog>;
}

export const Confirm = ({ action, danger, onConfirm, children, ...dialog }: Omit<DialogProps, 'children'> & { action: string; danger?: boolean; onConfirm(): void; children?: ReactNode }) =>
  <Dialog {...dialog} size="small" plain>{children}<div className="confirm-actions"><button type="button" onClick={dialog.onClose}>취소</button><button type="button" className={danger ? 'danger' : 'primary'} onClick={onConfirm}>{action}</button></div></Dialog>;

export function SidePanel({ open, label, className, onClose, children }: { open: boolean; label: string; className: string; onClose(): void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) close.current(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);
  return <section ref={panel} className={`side-panel ${className}`} aria-label={label} tabIndex={-1} hidden={!open}>{children}</section>;
}

type Message = { id: number; text: string; error: boolean };
let messages: Message[] = [], sequence = 0;
const listeners = new Set<() => void>();
const publish = (next: Message[]) => { messages = next; listeners.forEach((listener) => listener()); };
export function toast(text: string, error = false) {
  const id = ++sequence;
  publish([...messages.filter((message) => message.text !== text), { id, text, error }].slice(-3));
  setTimeout(() => publish(messages.filter((message) => message.id !== id)), error ? 6000 : 3000);
}
export function Toaster() {
  const current = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => messages);
  return <div className="toaster" popover="manual" ref={(node) => { if (node?.matches(':popover-open')) node.hidePopover(); node?.showPopover(); }}>
    <div role="status">{current.filter((message) => !message.error).map((message) => <p key={message.id}>{message.text}</p>)}</div>
    {current.filter((message) => message.error).map((message) => <p key={message.id} role="alert">{message.text}</p>)}
  </div>;
}

export const Skeleton = ({ count, className = '' }: { count: number; className?: string }) => <>{Array.from({ length: count }, (_, index) => <div key={index} className={`skeleton ${className}`} aria-hidden="true" />)}</>;
