export interface StaticNode {
  type: 0 | 2 | 3;
  id: number;
  tagName?: string;
  attributes?: Record<string, string>;
  childNodes?: StaticNode[];
  textContent?: string;
}

export const SNAPSHOT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";
const tags = new Set('html head body main header footer nav section article div span p br h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr td th pre code b strong i em small hr label button a'.split(' '));
const dimensions = new Set('width height min-width min-height max-width max-height margin margin-top margin-bottom margin-left margin-right padding padding-top padding-bottom padding-left padding-right font-size border-width border-radius line-height'.split(' '));

export function maskSnapshotText(value: string) {
  return value.replace(/\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[토큰 제외]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[이메일 제외]')
    .replace(/\b(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}\b/g, '[인증 정보 제외]')
    .replace(/(?<!\d)(?:\d[ .-]?){12,18}\d(?!\d)/g, '[개인정보 제외]')
    .replace(/(?<!\d)(?:(?:0|\+82[ .-]?(?:\(0\)[ .-]?)?)1[016789][ .-]?\d{3,4}[ .-]?\d{4}|\d{6}[ .-]?[1-8]\d{6})(?!\d)/g, '[개인정보 제외]');
}

function safeStyle(value: unknown) {
  if (typeof value !== 'string' || value.length > 4000) return '';
  const result: string[] = [];
  for (const declaration of value.split(';')) {
    const [rawName, rawValue, extra] = declaration.split(':');
    if (extra !== undefined || !rawValue) continue;
    const name = rawName.trim().toLowerCase(), content = rawValue.trim().toLowerCase();
    if (dimensions.has(name) && /^-?\d{1,4}(?:\.\d{1,3})?(?:px|%|em|rem)?$/.test(content) && Math.abs(parseFloat(content)) <= 8192) result.push(`${name}:${content}`);
    else if (['color', 'background-color', 'border-color'].includes(name) && /^(?:#[\da-f]{3,8}|rgba?\([\d.,%\s]+\)|[a-z]{1,20})$/.test(content)) result.push(`${name}:${content}`);
    else if (name === 'display' && ['block', 'inline', 'inline-block', 'flex', 'grid', 'none', 'table', 'table-row', 'table-cell'].includes(content)) result.push(`${name}:${content}`);
    else if (name === 'font-weight' && /^(?:normal|bold|[1-9]00)$/.test(content)) result.push(`${name}:${content}`);
    else if (name === 'text-align' && ['left', 'right', 'center', 'start', 'end'].includes(content)) result.push(`${name}:${content}`);
  }
  return result.join(';');
}

export function sanitizeSnapshot(value: unknown): StaticNode {
  let count = 0;
  let sequence = 0;
  const walk = (input: unknown, depth: number): StaticNode | null => {
    if (++count > 20_000 || depth > 60 || !input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid snapshot');
    const node = input as Record<string, unknown>;
    if (node.type === 3) {
      if (typeof node.textContent !== 'string' || node.textContent.length > 20_000) throw new Error('Invalid snapshot text');
      return { type: 3, id: ++sequence, textContent: maskSnapshotText(node.textContent) };
    }
    if (![0, 2].includes(node.type as number)) return null;
    let tagName: string | undefined;
    const attributes: Record<string, string> = {};
    if (node.type === 2) {
      if (typeof node.tagName !== 'string') throw new Error('Invalid snapshot tag');
      tagName = node.tagName.toLowerCase();
      const source = node.attributes && typeof node.attributes === 'object' ? node.attributes as Record<string, unknown> : {};
      if (Object.keys(source).some(name => ['hidden', 'contenteditable', 'data-feedback-private'].includes(name.toLowerCase())) || !tags.has(tagName)) return null;
      const style = safeStyle(source.style);
      if (style.split(';').includes('display:none')) return null;
      if (style) attributes.style = style;
    }
    if (!Array.isArray(node.childNodes)) throw new Error('Invalid snapshot children');
    const id = ++sequence;
    const childNodes = node.childNodes.map((child) => walk(child, depth + 1)).filter((child): child is StaticNode => child !== null);
    return node.type === 0 ? { type: 0, id, childNodes } : { type: 2, id, tagName, attributes, childNodes };
  };
  const root = walk(value, 0);
  if (!root || root.type !== 0) throw new Error('Snapshot document required');
  return root;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

export function snapshotBody(node: StaticNode): string {
  if (node.type === 3) return escapeHtml(node.textContent ?? '');
  const children = (node.childNodes ?? []).map(snapshotBody).join('');
  if (node.type === 0 || ['html', 'body'].includes(node.tagName ?? '')) return children;
  if (node.tagName === 'head') return '';
  const style = node.attributes?.style ? ` style="${escapeHtml(node.attributes.style)}"` : '';
  return `<${node.tagName}${node.tagName === 'button' ? ' disabled' : ''}${style}>${children}</${node.tagName}>`;
}

export function snapshotHtml(value: StaticNode) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(SNAPSHOT_CSP)}"><title>정적 화면 사본</title><style>body{margin:0;font:14px sans-serif;overflow-wrap:anywhere}*{box-sizing:border-box}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px}</style></head><body>${snapshotBody(value)}</body></html>`;
}
