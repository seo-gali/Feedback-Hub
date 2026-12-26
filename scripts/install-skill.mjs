import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from './workflow-hub.mjs';

const hub = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

export function installSkill(target) {
  const project = resolve(target);
  if (!statSync(project, { throwIfNoEntry: false })?.isDirectory()) throw new Error('프로젝트 폴더를 찾을 수 없습니다.');
  const inside = relative(hub, project);
  if (!isAbsolute(inside) && !/^(?:\.\.|\.local[\\/])/.test(inside)) throw new Error('Hub 밖의 프로젝트 경로를 지정해 주세요.');
  const destination = join(project, '.claude/skills/connect-feedback-hub');
  if (existsSync(destination) && !existsSync(join(destination, 'hub.json'))) throw new Error('같은 이름의 다른 스킬이 있습니다. 해당 폴더를 확인해 주세요.');
  const bytes = readFileSync(join(hub, 'packages/widget/dist/widget.iife.js')), sha256 = digest(bytes), integrity = `sha384-${digest(bytes, 'sha384', 'base64')}`;
  const sdk = `feedback-sdk.${sha256.slice(0, 12)}.js`, loader = join(destination, 'assets/feedback-widget.js');
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  cpSync(join(hub, 'skills/connect-feedback-hub'), destination, { recursive: true });
  writeFileSync(join(destination, 'assets', sdk), bytes);
  writeFileSync(loader, readFileSync(loader, 'utf8').replace('__SDK_FILE__', sdk).replace('__SDK_INTEGRITY__', integrity));
  writeFileSync(join(destination, '.gitattributes'), '* -text\n');
  writeFileSync(join(destination, 'hub.json'), `${JSON.stringify({ hub, sdk, sha256, integrity }, null, 2)}\n`);
  return { destination, sdk, sha256 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (!process.argv[2]) throw new Error('사용법: pnpm skill:install "<프로젝트 경로>"');
    const { destination, sdk } = installSkill(process.argv[2]);
    console.log(`설치 완료 ${destination}\n위젯 ${sdk}\n해당 프로젝트에서 /connect-feedback-hub 를 실행해 주세요.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
