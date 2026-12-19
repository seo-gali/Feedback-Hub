# Feedback Hub

웹 화면에서 발견한 문제와 데스크톱·CLI 오류를 **같은 프로젝트 보드**에서 접수하고, 담당자 지정부터 해결까지 추적합니다.

![웹 위젯의 화면 캡처와 프로그램의 오류 보고가 프로젝트 보드에 모입니다. 담당자는 댓글로 확인하고 처리 상태를 바꾸거나 자료를 ZIP으로 내보냅니다.](docs/feedback-flow.svg)

## 보드에서 할 수 있는 일

- **문제 재현** · 웹에서는 문제가 발생한 화면과 선택한 요소를, 프로그램에서는 버전과 실행 환경을 확인합니다.
- **협업** · 담당자를 지정하고 댓글에서 동료를 멘션합니다. 내부 메모는 요청자에게 보이지 않습니다.
- **프로젝트 관리** · 저장소, 개발 PC와 작업 폴더, 연결된 Codex 세션의 최근 활동을 확인합니다.

[웹 위젯 연결](docs/contracts/widget-sdk.md) · [Rust·Codex 연동](docs/integrations/project-clients.md) · [REST API](docs/contracts/api.md) · [ZIP 구성](docs/contracts/handoff-zip.md)

## 로컬에서 실행하기

Node.js 26.15.1 이상(26.x), pnpm, PostgreSQL 18을 사용합니다. 아래 명령은 의존성 설치와 [DB 권한 설정](docs/security/database-runtime-role.md)을 마친 환경에서 실행합니다. 루트의 [환경 변수 예시](.env.example)를 참고해 `.env`에 실행 계정과 관리 계정을 구분해 설정하세요.

```powershell
pnpm --filter @feedback-hub/api db:check
pnpm --filter @feedback-hub/api dev
```

API를 켜 둔 채 두 번째 터미널에서 관리 화면을 엽니다. 처음 실행하거나 화면 코드를 수정했다면 먼저 `pnpm --filter @feedback-hub/admin build`로 빌드하세요.

```powershell
pnpm --filter @feedback-hub/admin preview --host 127.0.0.1 --port 5174 --strictPort
```

[관리 화면 열기](http://127.0.0.1:5174) · [API 상태 확인](http://127.0.0.1:4000/api/health)

## 개발 문서

[시스템 구조](docs/architecture/system.md) · [데이터와 권한](docs/architecture/data-and-auth.md) · [검증 자동화](docs/results/31-workflow-ops.md) · [검증 기록](docs/results/README.md) · [백업과 복원](docs/security/backups.md)

화면 예시와 단계별 설명은 저장소를 내려받은 뒤 [docs/overview.html](docs/overview.html)을 브라우저에서 열어 확인하세요.
