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
    return { canvas, partial: false, note: '직접 첨부 이미지입니다. 민감 영역을 드래그해 가린 뒤 최종 검토하세요.' };
  } finally { bitmap.close(); }
}

export function prepareScreen(target?: CaptureTarget): CapturedEvidence {
  const canvas = imageCanvas(innerWidth, innerHeight), drawing = canvas.getContext('2d')!;
  drawing.fillStyle = 'white'; drawing.fillRect(0, 0, canvas.width, canvas.height); drawing.font = '14px "Pretendard Variable", Pretendard, sans-serif';
  let visited = 0;
  for (const element of [document.body, ...document.body.querySelectorAll<HTMLElement>('*')]) {
    if (!(element instanceof HTMLElement) || ++visited > 5000 || element.closest('feedback-hub-root')) continue;
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    if (!box.width || !box.height || style.display === 'none' || style.visibility !== 'visible' || box.bottom < 0 || box.top > innerHeight) continue;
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
    note: `DOM 기반 부분 캡처입니다. 이미지·차트·WebGL·폰트·줄바꿈은 원본과 다르거나 누락될 수 있습니다.${dom ? '' : ' DOM 생성은 실패해 구조 자료가 없습니다.'} 원본 시각 증거가 필요하면 직접 이미지를 첨부하세요.` };
}


export function maskControls(canvas: HTMLCanvasElement, changed: () => void) {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '마스킹할 이미지 미리보기');
  const group = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = '숫자로 영역 가리기';
  group.append(title);
  const controls = ['왼쪽 위치', '위쪽 위치', '너비', '높이'].map((name, i) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'number'; input.inputMode = 'numeric';
    input.min = i < 2 ? '0' : '1'; input.max = i < 2 ? '99' : '100';
    input.value = i < 2 ? '0' : '10';
    label.append(name + ' (%)', input); group.append(label);
    return input;
  });
  const apply = document.createElement('button'), status = document.createElement('span');
  status.setAttribute('role', 'status');
  apply.type = 'button'; apply.textContent = '영역 가리기';
  apply.onclick = () => {
    const [x, y, width, height] = controls.map(input => input.valueAsNumber);
    const invalid = controls.find(input => !Number.isFinite(input.valueAsNumber) || !input.validity.valid)
      ?? (x + width > 100 ? controls[2] : y + height > 100 ? controls[3] : null);
    if (invalid) { status.textContent = '영역이 이미지 안에 들어오도록 정수로 입력하세요.'; invalid.focus(); return; }
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = 'black';
    const left = Math.floor(x * canvas.width / 100), top = Math.floor(y * canvas.height / 100);
    drawing.fillRect(left, top, Math.ceil((x + width) * canvas.width / 100) - left, Math.ceil((y + height) * canvas.height / 100) - top);
    changed(); status.textContent = '영역을 가렸습니다. 이미지를 다시 확인하세요.';
  };
  group.append(apply, status);
  return group;
}
