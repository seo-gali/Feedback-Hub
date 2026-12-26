import type { FeedbackStatus } from '@feedback-hub/contracts';

interface DragOptions { id: string; accepts(status: FeedbackStatus): boolean; drop(status: FeedbackStatus): boolean }
const holdDelay = 260, threshold = 6, edge = 56;

export function startCardDrag(event: PointerEvent, card: HTMLElement, { id, accepts, drop }: DragOptions) {
  if (event.button || !event.isPrimary) return;
  const scroller = card.closest<HTMLElement>('.lanes');
  if (!scroller) return;
  const lanes = [...scroller.querySelectorAll<HTMLElement>('[data-lane]')], origin = { x: event.clientX, y: event.clientY };
  const controller = new AbortController(), listen = { signal: controller.signal };
  const touch = event.pointerType !== 'mouse';
  let pointer = origin, ghost: HTMLElement | null = null, target: HTMLElement | null = null, frame = 0;
  const place = () => `translate(${pointer.x - origin.x}px,${pointer.y - origin.y}px) scale(1.03)`;
  const stop = () => { clearTimeout(hold); cancelAnimationFrame(frame); controller.abort(); };

  const lift = () => {
    const box = card.getBoundingClientRect();
    ghost = card.cloneNode(true) as HTMLElement;
    ghost.className = 'card-ghost'; ghost.inert = true;
    Object.assign(ghost.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px`, transform: place() });
    document.body.append(ghost);
    card.dataset.lifted = '';
    for (const lane of lanes) lane.dataset.drop = accepts(lane.dataset.lane as FeedbackStatus) ? 'open' : 'closed';
    const follow = () => {
      const box = scroller.getBoundingClientRect();
      scroller.scrollLeft += pointer.x > box.right - edge ? 14 : pointer.x < box.left + edge ? -14 : 0;
      ghost!.style.transform = place();
      const lane = document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>('[data-drop=open]') ?? null;
      if (lane !== target) { target?.removeAttribute('data-over'); lane?.setAttribute('data-over', ''); target = lane; }
      frame = requestAnimationFrame(follow);
    };
    follow();
  };
  const settle = (accepted: boolean) => {
    stop();
    if (!ghost) return;
    const flying = ghost, status = target?.dataset.lane as FeedbackStatus | undefined;
    for (const lane of lanes) { delete lane.dataset.drop; lane.removeAttribute('data-over'); }
    const moved = accepted && status !== undefined && drop(status);
    const landing = (moved ? scroller.querySelector<HTMLElement>(`[data-id="${id}"]`) : null) ?? card;
    landing.dataset.lifted = '';
    const box = landing.getBoundingClientRect(), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const x = box.x - parseFloat(flying.style.left), y = box.y - parseFloat(flying.style.top);
    void flying.animate({ transform: `translate(${x}px,${y}px)` }, { duration: calm ? 0 : 240, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'forwards' }).finished
      .finally(() => { flying.remove(); delete landing.dataset.lifted; delete card.dataset.lifted; });
  };
  const hold = touch ? window.setTimeout(lift, holdDelay) : 0;

  window.addEventListener('pointermove', (move) => {
    pointer = { x: move.clientX, y: move.clientY };
    if (ghost || Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < threshold) return;
    if (touch) stop(); else lift();
  }, listen);
  window.addEventListener('pointerup', () => {
    if (ghost) {
      const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
    }
    settle(true);
  }, listen);
  window.addEventListener('pointercancel', () => settle(false), listen);
  window.addEventListener('blur', () => settle(false), listen);
  window.addEventListener('keydown', (key) => { if (ghost && key.key === 'Escape') { key.preventDefault(); key.stopPropagation(); settle(false); } }, { ...listen, capture: true });
  window.addEventListener('touchmove', (move) => { if (ghost) move.preventDefault(); }, { ...listen, passive: false });
  window.addEventListener('contextmenu', (menu) => { if (touch) menu.preventDefault(); }, listen);
}
