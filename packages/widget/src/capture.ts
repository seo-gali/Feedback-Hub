import { Mirror, snapshot } from 'rrweb-snapshot';
import { sanitizeSnapshot, maskSnapshotText, type StaticNode } from '@feedback-hub/contracts';

export interface CaptureTarget { selector_hint: string; rect: { x: number; y: number; width: number; height: number } }
export interface CapturedEvidence {
  canvas: HTMLCanvasElement;
  dom?: StaticNode;
  target?: CaptureTarget;
  partial: boolean;
  note: string;
}

const blocked = '[data-feedback-private],[contenteditable],feedback-hub-root,input,textarea,select,script,style,link,meta,iframe,canvas,svg,img,video,audio,object,embed';
const styleFields = ['display', 'width', 'height', 'padding', 'margin', 'color', 'background-color', 'font-size', 'font-weight', 'text-align'];

function imageCanvas(width: number, height: number) {
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16_777_216) throw new Error('화면·이미지 크기가 수집 한도를 초과했습니다.');
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  return canvas;
}

export async function canvasPng(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('이미지 변환에 실패했습니다.')), 'image/png'));
  if (blob.size > 10 * 1024 * 1024) throw new Error('변환한 이미지가 10 MiB를 초과했습니다. 더 작은 이미지를 선택해 주세요.');
  return blob;
}

export async function prepareImage(file: File): Promise<CapturedEvidence> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) throw new Error('10 MiB 이하 PNG·JPEG·WebP 이미지를 선택해 주세요.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = imageCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    await canvasPng(canvas);
    return { canvas, partial: false, note: '' };
  } finally { bitmap.close(); }
}

export function prepareScreen(target?: CaptureTarget): CapturedEvidence {
  const canvas = imageCanvas(innerWidth, innerHeight), drawing = canvas.getContext('2d')!;
  drawing.fillStyle = 'white'; drawing.fillRect(0, 0, canvas.width, canvas.height); drawing.font = '14px "Pretendard Variable", Pretendard, sans-serif';
  let visited = 0;
  for (const element of [document.body, ...document.body.querySelectorAll<HTMLElement>('*')]) {
    if (!(element instanceof HTMLElement) || ++visited > 5000 || element.closest('feedback-hub-root')) continue;
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    if (box.width <= 1 || box.height <= 1 || style.display === 'none' || style.visibility !== 'visible' || box.bottom < 0 || box.top > innerHeight) continue;
    if (element.closest(blocked)) {
      if (element.matches('[data-feedback-private],[contenteditable],input,textarea,select')) { drawing.fillStyle = 'black'; drawing.fillRect(box.x, box.y, box.width, box.height); }
      continue;
    }
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') { drawing.fillStyle = style.backgroundColor; drawing.fillRect(box.x, box.y, box.width, box.height); }
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      drawing.fillStyle = style.color; drawing.fillText(maskSnapshotText(node.textContent).trim().slice(0, 300), rect.x, rect.y + Math.min(16, rect.height), rect.width);
    }
  }
  let dom: StaticNode | undefined;
  try {
    const mirror = new Mirror();
    const tree = snapshot(document, { mirror, blockSelector: blocked, maskAllInputs: true, maskInputFn: () => '[입력 제외]', maskTextSelector: '*', maskTextFn: maskSnapshotText,
      inlineStylesheet: false, inlineImages: false, recordCanvas: false, slimDOM: 'all' });
    const styles = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const record = node as { id: number; type: number; attributes?: Record<string, unknown>; childNodes?: unknown[] };
      const source = mirror.getNode(record.id);
      if (record.type === 2 && source instanceof HTMLElement && !source.closest(blocked)) {
        const style = getComputedStyle(source);
        if (style.display === 'none' || style.visibility !== 'visible') { record.attributes = { 'data-feedback-private': '' }; return; }
        record.attributes = { ...record.attributes, style: styleFields.map((field) => `${field}:${style.getPropertyValue(field)}`).join(';') };
      }
      record.childNodes?.forEach(styles);
    };
    styles(tree); dom = sanitizeSnapshot(tree);
    if (new Blob([JSON.stringify(dom)]).size > 5 * 1024 * 1024) dom = undefined;
  } catch { dom = undefined; }
  let result = canvas;
  if (target) {
    const x = Math.max(0, Math.floor(target.rect.x)), y = Math.max(0, Math.floor(target.rect.y));
    const width = Math.min(canvas.width, Math.ceil(target.rect.x + target.rect.width)) - x, height = Math.min(canvas.height, Math.ceil(target.rect.y + target.rect.height)) - y;
    if (width <= 0 || height <= 0) throw new Error('선택 영역이 화면 밖입니다. 다시 선택해 주세요.');
    result = imageCanvas(width, height); result.getContext('2d')!.drawImage(canvas, x, y, width, height, 0, 0, width, height);
  }
  return { canvas: result, dom, target, partial: true,
    note: `글자와 배경만 옮긴 부분 캡처입니다. 이미지와 차트는 직접 첨부해 주세요.${dom ? '' : ' 화면 구조 자료는 만들지 못했습니다.'}` };
}


const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  node.className = className; node.textContent = text;
  return node;
};

export function maskEditor(canvas: HTMLCanvasElement, changed: () => void) {
  const root = element('div', 'mask-editor'), stage = element('div'), marquee = element('div');
  stage.style.cssText = 'position:relative;width:fit-content;max-width:100%;line-height:0;overflow:hidden';
  marquee.style.cssText = 'position:absolute;pointer-events:none;background:#000c;outline:1px solid #fff';
  marquee.hidden = true;
  canvas.style.cssText = 'max-width:100%;height:auto;touch-action:none;cursor:crosshair';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '가릴 이미지');
  stage.append(canvas, marquee);

  const cover = (left: number, top: number, right: number, bottom: number) => {
    const drawing = canvas.getContext('2d')!, x = Math.floor(left * canvas.width), y = Math.floor(top * canvas.height);
    drawing.fillStyle = 'black';
    drawing.fillRect(x, y, Math.max(1, Math.ceil(right * canvas.width) - x), Math.max(1, Math.ceil(bottom * canvas.height) - y));
    changed();
  };
  let start: { x: number; y: number } | null = null;
  const area = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect(), clamp = (value: number) => Math.min(1, Math.max(0, value));
    const x = clamp((event.clientX - box.x) / box.width), y = clamp((event.clientY - box.y) / box.height), from = start ?? { x, y };
    return { left: Math.min(from.x, x), top: Math.min(from.y, y), right: Math.max(from.x, x), bottom: Math.max(from.y, y) };
  };
  const end = () => { start = null; marquee.hidden = true; };
  canvas.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button) return;
    const { left, top } = area(event);
    start = { x: left, y: top }; canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!start) return;
    const { left, top, right, bottom } = area(event);
    Object.assign(marquee.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%` });
    marquee.hidden = false;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!start) return;
    const { left, top, right, bottom } = area(event);
    end();
    if (right > left && bottom > top) cover(left, top, right, bottom);
  });
  canvas.addEventListener('pointercancel', end);

  const group = element('details'), status = element('span'), apply = element('button', '', '영역 가리기');
  group.append(element('summary', '', '숫자로 영역 가리기'));
  const inputs = ['왼쪽 위치', '위쪽 위치', '너비', '높이'].map((name, index) => {
    const label = element('label', '', `${name} (%)`), input = element('input');
    input.type = 'number'; input.inputMode = 'numeric';
    input.min = index < 2 ? '0' : '1'; input.max = index < 2 ? '99' : '100'; input.value = index < 2 ? '0' : '10';
    label.append(input); group.append(label);
    return input;
  });
  status.setAttribute('role', 'status');
  apply.type = 'button';
  apply.addEventListener('click', () => {
    const [x, y, width, height] = inputs.map((input) => input.valueAsNumber);
    const invalid = inputs.find((input) => !input.validity.valid || !Number.isFinite(input.valueAsNumber))
      ?? (x + width > 100 ? inputs[2] : y + height > 100 ? inputs[3] : null);
    if (invalid) { status.textContent = '영역이 이미지 안에 들어오도록 정수로 입력해 주세요.'; invalid.focus(); return; }
    cover(x / 100, y / 100, (x + width) / 100, (y + height) / 100);
    status.textContent = '영역을 가렸습니다.';
  });
  group.append(apply, status);
  root.append(stage, group);
  return root;
}
