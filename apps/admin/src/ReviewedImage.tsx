import { useEffect, useRef, useState } from 'react';
import { maskEditor, prepareImage } from '../../../packages/widget/src/capture';

export interface ImageReview { canvas: HTMLCanvasElement; reviewed: boolean }

export function ReviewedImage({ name, value, disabled, onChange }: { name: string; value: ImageReview | null; disabled: boolean; onChange(value: ImageReview | null): void }) {
  const host = useRef<HTMLDivElement>(null), selection = useRef(0), change = useRef(onChange), [error, setError] = useState('');
  const canvas = value?.canvas;
  useEffect(() => { change.current = onChange; });
  useEffect(() => () => { selection.current++; }, []);
  useEffect(() => { if (canvas) host.current?.replaceChildren(maskEditor(canvas, () => change.current({ canvas, reviewed: false }))); }, [canvas]);
  return <div className="reviewed-image">
    <input name={name} aria-label="새 이미지 (10 MiB 이하 PNG, JPEG, WebP)" type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={async (event) => {
      const file = event.currentTarget.files?.[0], current = ++selection.current;
      setError(''); onChange(null);
      if (!file) return;
      try { const { canvas } = await prepareImage(file); if (current === selection.current) change.current({ canvas, reviewed: false }); }
      catch { if (current === selection.current) setError('10 MiB 이하의 PNG, JPEG, WebP 이미지를 선택해 주세요.'); }
    }} />
    {error && <p role="alert">{error}</p>}
    {value && <><div ref={host} inert={disabled} />
      <label className="check"><input type="checkbox" name={`${name}-reviewed`} checked={value.reviewed} disabled={disabled} onChange={(event) => onChange({ ...value, reviewed: event.currentTarget.checked })} />민감정보를 모두 가렸습니다.</label></>}
  </div>;
}
