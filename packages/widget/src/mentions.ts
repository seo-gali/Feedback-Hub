import { insertMention, mentionQuery } from '@feedback-hub/contracts';

export function mentionField(field: HTMLElement, selected: HTMLElement) {
  const textarea = field.querySelector('textarea')!, list = field.querySelector<HTMLUListElement>('[role=listbox]')!;
  const people = new Map<string, string>(), picked = new Set<string>();
  let options: [string, string][] = [], active = 0;
  textarea.setAttribute('aria-controls', list.id);
  const ids = () => [...picked].filter((id) => people.has(id) && textarea.value.includes(`@${people.get(id)}`));
  const close = () => { options = []; list.hidden = true; textarea.removeAttribute('aria-activedescendant'); };
  const render = () => {
    list.replaceChildren(...options.map(([id, name], index) => {
      const item = document.createElement('li');
      item.id = `mention-${index}`; item.setAttribute('role', 'option'); item.setAttribute('aria-selected', String(index === active));
      item.textContent = options.filter((option) => option[1] === name).length > 1 ? `${name} (${id.slice(0, 8)})` : name;
      item.addEventListener('pointerdown', (event) => { event.preventDefault(); choose(index); });
      return item;
    }));
    list.hidden = !options.length;
    if (options.length) { textarea.setAttribute('aria-activedescendant', `mention-${active}`); list.children[active].scrollIntoView({ block: 'nearest' }); }
  };
  const update = () => {
    const query = mentionQuery(textarea.value, textarea.selectionStart)?.toLowerCase();
    if (query === undefined) close();
    else { options = [...people].filter(([, name]) => name.toLowerCase().includes(query)); active = 0; render(); if (!options.length) close(); }
    const names = ids().map((id) => people.get(id));
    selected.textContent = names.length ? `알림 대상: ${names.join(', ')}` : '';
  };
  const choose = (index: number) => {
    const [id, name] = options[index], next = insertMention(textarea.value, textarea.selectionStart, name);
    picked.add(id); textarea.value = next.text; textarea.focus(); textarea.setSelectionRange(next.caret, next.caret);
    update(); close();
  };
  textarea.addEventListener('input', update);
  textarea.addEventListener('blur', close);
  textarea.addEventListener('keydown', (event) => {
    if (!options.length || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') active = (active + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
    else if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); return choose(active); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); return close(); }
    else return;
    event.preventDefault(); render();
  });
  return { people, ids, clear() { textarea.value = ''; picked.clear(); update(); } };
}
