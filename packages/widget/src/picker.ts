import type { CaptureTarget } from './capture';

const excluded = '[data-feedback-private],[contenteditable],input,textarea,select,iframe';

export function pickElement(root: ShadowRoot, signal: AbortSignal, done: (result: CaptureTarget | 'private' | null) => void) {
  const outline = document.createElement('div'), hint = document.createElement('p');
  outline.className = 'pick-outline'; outline.hidden = true;
  hint.className = 'pick-hint'; hint.setAttribute('role', 'status');
  hint.textContent = '캡처할 요소를 클릭해 주세요. Esc를 누르면 취소됩니다.';
  root.append(outline, hint);
  const controller = new AbortController(), options = { capture: true, signal: AbortSignal.any([signal, controller.signal]) };
  const finish = (result: Parameters<typeof done>[0]) => { controller.abort(); outline.remove(); hint.remove(); done(result); };
  const elementOf = (event: Event) => event.target instanceof Element && !event.target.closest('feedback-hub-root') ? event.target : null;
  const highlight = (event: Event) => {
    const box = elementOf(event)?.getBoundingClientRect();
    outline.hidden = !box;
    if (box) Object.assign(outline.style, { width: `${box.width}px`, height: `${box.height}px`, transform: `translate(${box.x}px,${box.y}px)` });
    outline.toggleAttribute('data-blocked', Boolean(elementOf(event)?.closest(excluded)));
  };
  document.addEventListener('pointerover', highlight, options);
  document.addEventListener('focusin', highlight, options);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation(); finish(null);
  }, options);
  document.addEventListener('click', (event) => {
    event.preventDefault(); event.stopPropagation();
    const element = elementOf(event);
    if (!element) return;
    if (element.closest(excluded)) return finish('private');
    const { x, y, width, height } = element.getBoundingClientRect(), siblings = [...element.parentElement?.children ?? [element]].filter((item) => item.tagName === element.tagName);
    finish({ selector_hint: `${element.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(element) + 1})`, rect: { x, y, width, height } });
  }, options);
  return () => { if (!controller.signal.aborted) finish(null); };
}
