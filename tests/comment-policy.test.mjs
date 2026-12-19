import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compareBaseline, findComments, fingerprint, powerShellComments } from '../scripts/check-comments.mjs';

test('코드 문자열·정규식·템플릿·JSX의 표식을 주석으로 오인하지 않음', () => {
  for (const source of ["const url = 'https://host/**';", "const pattern = /\\/\\*/;", "const text = `// literal /* value */`;", 'const view = <span title="/* literal */">// text</span>;']) assert.deepEqual(findComments('sample.tsx', source), []);
  const source = 'const value = 1; // first\n/* second */\n/* third */ const other = 2;';
  assert.deepEqual(findComments('sample.ts', source).map(range => source.slice(range.start, range.end)), ['// first', '/* second */', '/* third */']);
  const jsx = 'const view = <span>{/* real */}text</span>;';
  assert.deepEqual(findComments('sample.tsx', jsx).map(range => jsx.slice(range.start, range.end)), ['/* real */']);
});

test('CSS·HTML의 문자열과 실제 주석 및 내장 코드를 구분', () => {
  const css = 'a { content: "/* literal */"; } /* real */';
  assert.deepEqual(findComments('sample.css', css).map(range => css.slice(range.start, range.end)), ['/* real */']);
  const html = '<div title="a > <!-- literal -->">text</div><!-- real --><script>const url="https://host"; // script\n</script><style>/* style */</style><textarea><!-- literal --></textarea>';
  assert.deepEqual(findComments('sample.html', html).map(range => html.slice(range.start, range.end)), ['<!-- real -->', '// script', '/* style */']);
});

test('SQL·설정의 인용부와 중첩 블록을 구분', () => {
  const sql = "SELECT '-- literal', $$/* literal */$$; -- real\n/* outer /* inner */ end */";
  assert.deepEqual(findComments('sample.sql', sql).map(range => sql.slice(range.start, range.end)), ['-- real', '/* outer /* inner */ end */']);
  const yaml = 'color: "#fff"\nname: value # real\n';
  assert.deepEqual(findComments('sample.yml', yaml).map(range => yaml.slice(range.start, range.end)), ['# real']);
});

test('PowerShell 파서가 문자열과 블록/줄 주석을 구분', async () => {
  const folder = await mkdtemp(resolve(process.env.HUB_TEST_TEMP ?? '.local', 'comment-parser-')), file = resolve(folder, 'sample.ps1');
  const source = 'Write-Output "# literal"\n# real\n<# block #>\n';
  await writeFile(file, source);
  assert.deepEqual(powerShellComments([file]).map(range => source.slice(range.start, range.end)), ['# real', '<# block #>']);
  const withBom = '\uFEFF' + source.replace('# real', '# 실제 주석');
  await writeFile(file, withBom);
  assert.deepEqual(powerShellComments([file]).map(range => withBom.slice(range.start, range.end)), ['# 실제 주석', '<# block #>']);
});

test('기준선은 신규·변경·중복 주석을 거부하고 삭제만 반영', () => {
  const existing = { file: 'a.ts', sha256: fingerprint('// old'), count: 1 };
  assert.equal(compareBaseline([existing], [existing]).additions.length, 0);
  assert.equal(compareBaseline([{ ...existing, sha256: fingerprint('// new') }], [existing]).additions.length, 1);
  assert.equal(compareBaseline([existing, existing], [existing]).additions.length, 2);
  assert.equal(compareBaseline([{ ...existing, file: 'b.ts' }], [existing]).additions.length, 1);
  const reduced = compareBaseline([], [existing]);
  assert.equal(reduced.additions.length, 0); assert.equal(reduced.reductions.length, 1); assert.deepEqual(reduced.pruned, []);
  assert.equal(fingerprint('/* old\r\nvalue */'), fingerprint('/* old\nvalue */'));
});
