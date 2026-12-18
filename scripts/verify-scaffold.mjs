import { existsSync, readFileSync } from 'node:fs';

const required = [
  'AGENTS.md', 'CODEX_TASK.md', 'DESIGN.md', '.project/plan.md',
  'docs/instructions/01-implementation.md',
  'docs/instructions/02-boiler-ops-integration.md',
  'docs/architecture/system.md',
  'docs/architecture/data-and-auth.md',
  'docs/architecture/capture-and-storage.md',
  'docs/contracts/api.md',
  'docs/contracts/widget-sdk.md',
  'docs/contracts/handoff-zip.md',
  'docs/results/01-implementation.md',
  'docs/templates/handoff-README.md',
  'docs/references/legacy-feedback-board.md',
  '.env.example', 'docker-compose.yml',
  'apps/api/sql/001_init.sql', 'apps/api/sql/002_feedback_workflow.sql', 'apps/api/sql/003_architecture.sql',
  'apps/api/src/index.ts', 'apps/admin/src/App.tsx',
  'docs/integrations/boiler-ops-agent.md',
  'docs/integrations/dockslate.md',
  'docs/integrations/boiler-ops-agent-codex.md',
  'packages/widget/src/index.ts', 'packages/contracts/src/index.ts'
];

const missing = required.filter((file) => !existsSync(file));
const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
if (!packageJson.workspaces?.length) missing.push('package.json(workspaces)');

if (missing.length) {
  console.error('필수 파일 누락:', missing.join(', '));
  process.exitCode = 1;
} else {
  console.log('프로젝트 구조 검증 완료: 필수 파일', required.length, '개 확인');
  console.log('주의: 기능 테스트나 빌드 통과를 뜻하지 않습니다.');
}
