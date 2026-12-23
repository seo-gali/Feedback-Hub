# 로컬에서 Feedback Hub 열기

Node.js 26.15.1 이상(26.x), pnpm, PostgreSQL 18을 사용합니다. 의존성 설치와 [DB 권한 설정](security/database-runtime-role.md)을 마친 뒤 [환경 변수 예시](../.env.example)를 참고해 루트의 `.env`에 실행 계정과 관리 계정을 구분해 설정하세요.

새 작업 공간에서는 pnpm 12.26.0으로 루트에서 `pnpm install --frozen-lockfile --ignore-scripts`를 실행한다. 내부 계약 패키지를 먼저 `pnpm --filter @feedback-hub/contracts build`로 빌드한다. 새 DB에는 관리 계정으로 `pnpm db:migrate`를 실행하고 006까지 적용되었는지 확인한다. 실행 역할 생성이 나중이면 [권한 설정](security/database-runtime-role.md)의 함수 권한도 적용한다.

첫 번째 터미널에서 DB 연결을 확인하고 API를 시작합니다.

```powershell
pnpm --filter @feedback-hub/api db:check
pnpm --filter @feedback-hub/api dev
```

두 번째 터미널에서 관리 화면을 실행합니다.

```powershell
pnpm --filter @feedback-hub/admin dev
```

[관리 화면](http://127.0.0.1:5174)에서 로그인한 뒤 프로젝트를 선택하세요. [API 상태](http://127.0.0.1:4000/api/health)도 확인할 수 있습니다.

개발 서버 대신 빌드 결과를 확인하려면 5174 포트를 비우고 다음 명령을 실행하세요.

```powershell
pnpm --filter @feedback-hub/admin build
pnpm --filter @feedback-hub/admin preview --host 127.0.0.1 --port 5174 --strictPort
```

[시스템 구조](architecture/system.md) · [데이터와 권한](architecture/data-and-auth.md) · [검증 자동화](results/31-workflow-ops.md) · [검증 기록](results/README.md) · [백업과 복원](security/backups.md)
