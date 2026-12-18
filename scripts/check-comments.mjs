import ts from 'typescript';
import postcss from 'postcss';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const fingerprint = text => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

function scriptComments(file, text) {
  const source = file.endsWith('.json') ? ts.parseJsonText(file, text) : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const ranges = new Map();
  const literals = [];
  const add = (start, end) => { ranges.set(start, { start, end }); };
  const visit = node => {
    if (ts.isLiteralExpression(node) || node.kind === ts.SyntaxKind.JsxText || [ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail].includes(node.kind)) literals.push({ start: node.getStart(source), end: node.end });
    ts.forEachLeadingCommentRange(text, node.pos, add);
    ts.forEachTrailingCommentRange(text, node.end, add);
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  return [...ranges.values()].filter(range => !literals.some(literal => literal.start <= range.start && range.start < literal.end)).sort((a, b) => a.start - b.start);
}

function textComments(text, kind) {
  const result = [];
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (kind === 'sql' && char === '$') {
      const delimiter = /^\$(?:[A-Za-z_]\w*)?\$/.exec(text.slice(index))?.[0];
      if (delimiter) { const end = text.indexOf(delimiter, index + delimiter.length); index = end < 0 ? text.length : end + delimiter.length; continue; }
    }
    if (char === '"' || char === "'") {
      const quote = char, escaped = kind === 'env' || (kind === 'sql' && /[eE]/.test(text[index - 1] ?? ''));
      index++;
      while (index < text.length) {
        if (escaped && text[index] === '\\') { index += 2; continue; }
        if (text[index++] === quote) { if (text[index] === quote && kind !== 'env') index++; else break; }
      }
      continue;
    }
    if (kind === 'sql' && text.startsWith('/*', index)) {
      const start = index; let depth = 1; index += 2;
      while (index < text.length && depth) {
        if (text.startsWith('/*', index)) { depth++; index += 2; }
        else if (text.startsWith('*/', index)) { depth--; index += 2; }
        else index++;
      }
      result.push({ start, end: index }); continue;
    }
    if ((kind === 'sql' && text.startsWith('--', index)) || (kind !== 'sql' && char === '#' && (kind === 'env' || index === 0 || /\s/.test(text[index - 1])))) {
      const end = text.indexOf('\n', index);
      result.push({ start: index, end: end < 0 ? text.length : (text[end - 1] === '\r' ? end - 1 : end) });
      index = end < 0 ? text.length : end; continue;
    }
    index++;
  }
  return result;
}

function htmlComments(file, text) {
  const result = [];
  for (let index = 0; index < text.length;) {
    if (text.startsWith('<!--', index)) {
      const end = text.indexOf('-->', index + 4);
      result.push({ start: index, end: end < 0 ? text.length : end + 3 }); index = end < 0 ? text.length : end + 3; continue;
    }
    const tag = /^<([a-z][\w:-]*)\b/i.exec(text.slice(index));
    if (tag) {
      let end = index + tag[0].length, quote = '';
      for (; end < text.length; end++) { const char = text[end]; if (quote) { if (char === quote) quote = ''; } else if (char === '"' || char === "'") quote = char; else if (char === '>') break; }
      index = end + 1;
      if (['script', 'style', 'textarea', 'title'].includes(tag[1].toLowerCase())) {
        const closing = new RegExp(`</${tag[1]}\\s*>`, 'ig'); closing.lastIndex = index;
        const match = closing.exec(text), stop = match?.index ?? text.length;
        if (/^(script|style)$/i.test(tag[1])) for (const range of findComments(file + (tag[1].toLowerCase() === 'script' ? '.js' : '.css'), text.slice(index, stop))) result.push({ start: index + range.start, end: index + range.end });
        index = match ? closing.lastIndex : text.length;
      }
      continue;
    }
    index++;
  }
  return result;
}

export function findComments(file, text) {
  const extension = extname(file);
  if (['.ts', '.tsx', '.js', '.mjs', '.json'].includes(extension)) return scriptComments(file, text);
  if (extension === '.css') { const ranges = []; postcss.parse(text, { from: file }).walkComments(node => ranges.push({ start: node.source.start.offset, end: node.source.end.offset })); return ranges; }
  if (extension === '.html') return htmlComments(file, text);
  return textComments(text, extension === '.sql' ? 'sql' : file.endsWith('.env.example') ? 'env' : 'yaml');
}

export function powerShellComments(paths) {
  const bom = new Set(paths.filter(path => readFileSync(path, 'utf8').startsWith('\uFEFF')));
  return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('./comment-tokens.ps1', import.meta.url))], { input: JSON.stringify(paths), encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 }))
    .map(range => ({ ...range, start: range.start + (bom.has(range.file) ? 1 : 0), end: range.end + (bom.has(range.file) ? 1 : 0) }));
}

export async function inventory(root = resolve('.')) {
  const policy = JSON.parse(await readFile(new URL('./comment-policy.json', import.meta.url), 'utf8')), files = [];
  async function visit(path) {
    if ((await stat(path)).isDirectory()) { for (const name of await readdir(path)) if (!policy.excludedDirectories.includes(name)) await visit(resolve(path, name)); }
    else if (policy.extensions.includes(extname(path)) || path.endsWith('.env.example')) files.push(path);
  }
  for (const name of policy.roots) await visit(resolve(root, name));
  const texts = new Map(await Promise.all(files.map(async file => [file, await readFile(file, 'utf8')]))), records = [];
  function add(file, range) {
    const source = texts.get(file), text = source.slice(range.start, range.end), line = source.slice(0, range.start).split('\n').length;
    records.push({ file: relative(root, file).replace(/\\/g, '/'), line, text, sha256: fingerprint(text), lines: text.split(/\r\n|\r|\n/).length });
  }
  for (const [file, text] of texts) if (!file.endsWith('.ps1')) for (const range of findComments(file, text)) add(file, range);
  const psFiles = files.filter(file => file.endsWith('.ps1'));
  if (psFiles.length) for (const range of powerShellComments(psFiles)) add(range.file, range);
  return records.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

export function compareBaseline(records, baseline) {
  const actual = new Map(), allowed = new Map(baseline.map(entry => [`${entry.file}:${entry.sha256}`, entry]));
  for (const entry of records) { const key = `${entry.file}:${entry.sha256}`; actual.set(key, (actual.get(key) ?? 0) + 1); }
  const additions = records.filter(entry => (actual.get(`${entry.file}:${entry.sha256}`) ?? 0) > (allowed.get(`${entry.file}:${entry.sha256}`)?.count ?? 0));
  const reductions = baseline.filter(entry => (actual.get(`${entry.file}:${entry.sha256}`) ?? 0) < entry.count);
  return { additions, reductions, pruned: baseline.flatMap(entry => { const count = actual.get(`${entry.file}:${entry.sha256}`) ?? 0; return count ? [{ ...entry, count }] : []; }) };
}

async function main() {
  const records = await inventory();
  if (process.argv.includes('--inventory')) { console.log(JSON.stringify(records, null, 2)); return; }
  const path = new URL('./comment-baseline.json', import.meta.url), baseline = JSON.parse(await readFile(path, 'utf8'));
  const result = compareBaseline(records, baseline);
  if (result.additions.length) { console.error('새 주석 금지:', result.additions.map(entry => `${entry.file}:${entry.line}`).join(', ')); process.exitCode = 1; return; }
  if (process.argv.includes('--prune')) await writeFile(path, JSON.stringify(result.pruned, null, 2) + '\n');
  else if (result.reductions.length) { console.error('삭제한 주석의 기준선을 npm run comments:prune으로 줄여 주세요.'); process.exitCode = 1; return; }
  console.log(`주석 검사 통과: 기존 ${records.length}개, 신규 0개`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
