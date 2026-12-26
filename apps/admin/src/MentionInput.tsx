import { useId, useLayoutEffect, useRef, useState } from 'react';
import { insertMention, mentionQuery } from '@feedback-hub/contracts';
import type { Member } from './api';

export const mentionedIds = (text: string, picked: string[], members: Member[]) =>
  picked.filter((id) => members.some((member) => member.id === id && text.includes(`@${member.display_name}`)));

export function MentionInput({ label, name, value, members, onChange, onPick, onSubmit }: { label: string; name: string; value: string; members: Member[]; onChange(value: string): void; onPick(id: string): void; onSubmit(): void }) {
  const id = useId(), field = useRef<HTMLTextAreaElement>(null), caret = useRef<number | null>(null);
  const [query, setQuery] = useState<string | null>(null), [active, setActive] = useState(0);
  const options = query === null ? [] : members.filter((member) => member.display_name.toLowerCase().includes(query.toLowerCase()));
  useLayoutEffect(() => { if (caret.current !== null) { field.current?.setSelectionRange(caret.current, caret.current); caret.current = null; } }, [value]);
  const choose = (member: Member) => {
    const next = insertMention(value, field.current!.selectionStart, member.display_name);
    caret.current = next.caret; onPick(member.id); onChange(next.text); setQuery(null); field.current!.focus();
  };
  return <div className="mention-field">
    <label>{label}<textarea ref={field} name={name} maxLength={5000} required value={value} aria-autocomplete="list" aria-controls={options.length ? id : undefined} aria-activedescendant={options.length ? `${id}-${active}` : undefined}
      onChange={(event) => { onChange(event.target.value); setQuery(mentionQuery(event.target.value, event.target.selectionStart)); setActive(0); }} onBlur={() => setQuery(null)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (!options.length) { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); onSubmit(); } return; }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setActive((active + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        else if (event.key === 'Enter' || event.key === 'Tab') choose(options[active]);
        else if (event.key === 'Escape') setQuery(null);
        else return;
        event.preventDefault();
      }} /></label>
    {!!options.length && <ul className="mention-options" role="listbox" aria-label="멘션 대상" id={id}>{options.map((member, index) =>
      <li key={member.id} id={`${id}-${index}`} role="option" aria-selected={index === active} onPointerDown={(event) => { event.preventDefault(); choose(member); }}>
        {member.display_name}{options.filter((item) => item.display_name === member.display_name).length > 1 && ` (${member.id.slice(0, 8)})`}</li>)}</ul>}
  </div>;
}
