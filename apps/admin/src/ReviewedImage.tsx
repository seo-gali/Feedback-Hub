import { useEffect, useId, useRef, useState } from 'react';
import { maskControls, prepareImage } from '../../../packages/widget/src/capture';

export interface ImageReview { canvas: HTMLCanvasElement; reviewed: boolean }

export function ReviewedImage({ name, label, value, disabled, onChange }: {
  name: string; label: string; value: ImageReview | null; disabled: boolean; onChange(value: ImageReview | null): void;
}) {
  const id = useId(), host = useRef<HTMLDivElement>(null), generation = useRef(0);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; }, [onChange]);
  const [error, setError] = useState('');
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (!value || !host.current) return;
    const canvas = value.canvas, controller = new AbortController();
    const keyboard = maskControls(canvas, () => change.current({ canvas, reviewed: false }));
    keyboard.inert = Boolean(disabled);
    host.current.replaceChildren(canvas, keyboard);
    let start: { x: number; y: number } | null = null;
    const point = (event: PointerEvent) => { const box = canvas.getBoundingClientRect(); return { x: (event.clientX - box.x) * canvas.width / box.width, y: (event.clientY - box.y) * canvas.height / box.height }; };
    canvas.addEventListener('pointerdown', (event) => {
      if (disabled) return;
      start = point(event); canvas.setPointerCapture(event.pointerId);
    }, { signal: controller.signal });
    canvas.addEventListener('pointerup', (event) => {
      if (!start || disabled) return;
      const end = point(event), drawing = canvas.getContext('2d')!;
      drawing.fillStyle = 'black'; drawing.fillRect(Math.min(start.x, end.x), Math.min(start.y, end.y), Math.max(1, Math.abs(end.x - start.x)), Math.max(1, Math.abs(end.y - start.y)));
      start = null; change.current({ canvas, reviewed: false });
    }, { signal: controller.signal });
    canvas.addEventListener('pointercancel', () => { start = null; }, { signal: controller.signal });
    return () => { controller.abort(); canvas.remove(); };
  }, [value?.canvas, disabled]);
  return <div className="reviewed-image">
    <label htmlFor={id}>{label} · PNG/JPEG/WebP, 10 MiB 이하</label>
    <input id={id} name={name} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={async (event) => {
      const file = event.currentTarget.files?.[0], current = ++generation.current;
      setError(''); onChange(null);
      if (!file) return;
      try { const prepared = await prepareImage(file); if (current === generation.current) onChange({ canvas: prepared.canvas, reviewed: false }); }
      catch (reason) { if (current === generation.current) setError(reason instanceof Error ? reason.message : '이미지를 열지 못했습니다.'); }
    }} />
    {error && <p role="alert">{error}</p>}
    {value && <><p>드래그나 숫자 입력으로 민감 영역을 가린 뒤 최종 이미지를 검토하세요.</p><div ref={host} />
      <label className="checkbox-label"><input type="checkbox" name={`${name}-reviewed`} checked={value.reviewed} disabled={disabled} onChange={(event) => onChange({ ...value, reviewed: event.currentTarget.checked })} />민감정보 마스킹을 최종 확인했습니다.</label>
      <button type="button" disabled={disabled} onClick={() => { generation.current++; onChange(null); }}>이미지 제외</button></>}
  </div>;
}
