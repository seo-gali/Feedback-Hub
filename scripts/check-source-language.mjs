import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const forbidden = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
assert.equal(forbidden.test('선택자·직접·화면·최신·응답·회귀'), false);
for (const point of [0x79d8, 0x3042, 0x30a2]) assert.equal(forbidden.test(String.fromCodePoint(point)), true);
const roots = ['README.md', 'AGENTS.md', 'CODEX_TASK.md', 'DESIGN.md', '.project/plan.md', 'docs', 'scripts', 'tests', 'skills', 'apps/api/src', 'apps/admin/src', 'packages/contracts/src', 'packages/widget/src'];
const failures = [];
let files = 0;
function inspect(path) {
  if (statSync(path).isDirectory()) { for (const entry of readdirSync(path)) inspect(join(path, entry)); return; }
  if (!/\.(?:md|ts|tsx|mjs|js|ps1|json|html|css|yml)$/.test(path)) return;
  files++;
  if (forbidden.test(readFileSync(path, 'utf8'))) failures.push(path);
}
for (const path of roots) inspect(resolve(path));
if (failures.length) { console.error('표기 검사 실패:', failures.join(', ')); process.exitCode = 1; }
else console.log(`표기 검사 통과: ${files}개 파일, 자체 검사 4개`);
