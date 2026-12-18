# 프로젝트 통합 관리 구현 및 검증

검증일 2026-12-08. 격리 PostgreSQL 17.12, 실제 Google Chrome, 실제 Codex 로컬 기록과 컴파일한 Rust 예제로 확장 E2E가 통과했다. Hub의 기존 주요 API와 브라우저 흐름을 재검증했으며, 기존 ZIP 테스트 묶음은 PowerShell 스크립트 실행 제한으로 일부 실패했다.

## 변경 파일

- **기획·설계** `.project/plan.md`, `AGENTS.md`, `DESIGN.md`, `docs/instructions/03-project-integration.md`, `docs/architecture/system.md`, `docs/architecture/data-and-auth.md`, `docs/architecture/capture-and-storage.md`, `docs/contracts/api.md`, `docs/contracts/handoff-zip.md`.
- **프로젝트·세션** `apps/api/sql/005_project_integration.sql`, `apps/api/src/projects.ts`, `apps/api/src/app.ts`, `apps/admin/src/ProjectDashboard.tsx`, `apps/admin/src/App.tsx`, `apps/admin/src/styles.css`.
- **공통 피드백** `packages/contracts/src/index.ts`, `apps/api/src/feedback.ts`, `apps/api/src/files.ts`, `apps/api/src/handoff.ts`, `apps/admin/src/FeedbackBoard.tsx`.
- **연동·검증** `scripts/link-codex-session.mjs`, `docs/examples/native-feedback.rs`, `docs/integrations/project-clients.md`, `tests/project-integration.e2e.test.ts`, `docs/results/01-implementation.md`, 이 문서 및 `26-project-integration-resources.json`.

## 실행 결과

| 명령 또는 검사 | 종료 코드 | 확인한 동작 |
|---|---:|---|
| `node scripts/verify-scaffold.mjs`, `node scripts/check-source-language.mjs`, `node --check scripts/link-codex-session.mjs` | 각각 0 | 파일 구조와 표기, Codex 진입점 구문 |
| `node node_modules/typescript/bin/tsc -p packages/contracts/tsconfig.json` (작업 폴더 첫 실행) | 2 | 기존 `dist/snapshot.js`, `dist/snapshot.d.ts`에 `EPERM` 발생. 별도 사본에 의존성과 소스를 복사하고 검증해 재실행 |
| `node node_modules/typescript/bin/tsc -p <경로>/tsconfig.json` (`packages/contracts`, `packages/widget`, `apps/api`, `apps/admin`) | 각각 0 | 격리 사본에서 네 패키지 타입 검사·컴파일. 신규 E2E 파일 단독 타입 검사도 종료 0 |
| `node node_modules/vite/bin/vite.js build <경로>` (`packages/widget`, `apps/admin`) | 각각 0 | Widget IIFE·ES 및 Admin 배포용 번들 생성 |
| `initdb -D <격리 경로> -U integration_owner --auth=scram-sha-256 --pwfile=<테스트 파일> --locale=C --encoding=UTF8 --no-instructions` | 0 | SCRAM 전용 검사 클러스터 초기화 |
| `pg_ctl -D <격리 경로> -o '<loopback 설정>' -l <로그 경로> -w start` | 1 | 검증 계정에서 Windows 제한 토큰 생성 오류 87과 서버 시작 오류 3. `postgres -D <격리 경로> -h 127.0.0.1 -p 55434`를 같은 비관리자 계정에서 전경 실행하고 PostgreSQL 17.12 쿼리 성공 |
| `node --import tsx apps/api/scripts/migrate.ts` | 0 | 신규 회귀 DB에 001~005 적용. 별도의 확장 E2E에서는 001~004 상태에서 만든 기존 프로젝트·피드백을 유지한 채 실제 CLI로 005 적용 |
| `rustc --edition=2024 -C linker=<검증된 링크 도구> docs/examples/native-feedback.rs -o <격리 실행 파일>` | 0 | 표준 Rust 및 로컬 링크 도구로 컴파일 |
| `node --import tsx --test --test-force-exit --test-timeout=90000 tests/project-integration.e2e.test.ts` (최종) | 0 | 실제 브라우저 프로젝트 등록·수정·검색·PC·디렉터리·320px 배치, 기존 DB 데이터 보존, 프로젝트 간 접근 차단, DB 런타임 직접 권한 제약, Codex 기록, Rust 접수 및 상태 변경 |
| 기존 API·브라우저 회귀 10개 파일 실행 (최종) | 1 | 63개 중 58개 통과, 5개 실패. 실패한 하위 검사 3개와 상위 묶음 2개 모두 `read-zip.ps1` 실행 거부에서 이어졌다 |
| `System.IO.Compression.ZipFile.OpenRead`를 사용한 기존 테스트 생성 ZIP 별도 검사 | 0 | 테스트 ZIP 5개와 `feedback.json`에 기록된 공개 자산 14개의 파일 크기·SHA-256 일치. 기존 테스트 종료 상태는 그대로 실패로 기록 |

신규 E2E 첫 실행은 `PRIVATE_STORAGE_DIR`이 격리 사본의 `.local` 바깥을 가리켜 종료 1이었다. 신규 테스트가 자기 작업 디렉터리 아래에 전용 저장소를 만들도록 수정한 결과 재실행과 최종 실행이 모두 통과했다. 기존 회귀 첫 실행은 Admin 서버 미기동과 Widget 테스트의 `NODE_ENV=production` 초기화 때문에 추가 실패했다. 같은 빌드의 Admin 미리보기를 5174에서 열고 `NODE_ENV=test`로 재실행해 해당 항목들을 통과했다.

Codex는 프로젝트 작업 디렉터리와 일치한 실제 0.174.0 세션을 사용했다. 롤아웃 파일의 고유 ID와 대시보드 표시가 일치했고 같은 세션을 두 번 보내도 한 건이었다. 해당 첫 줄에는 모델명이 없어 `null`을 사용했다. 추가 도구 구분은 격리 테스트용 데이터로만 검사했다. Rust 요청은 실제 HTTP 201 후 같은 제출 ID로 200을 반환했다. 텍스트 첨부와 이미지 단독 스크린샷 저장·표시, 네이티브·웹의 같은 보드 열람, 네이티브 상태 변경 및 ZIP의 응답 SHA-256을 확인했다. 비밀값과 토큰은 검증 출력과 기록에 넣지 않았다.

## 다시 실행하는 방법

Node 24와 설치된 의존성을 검증하고 Contracts와 API·Admin·Widget 타입/빌드를 위 명령으로 수행한다. Admin·Widget은 Vite로 번들링한다. 검증용 Admin 빌드의 `VITE_FEEDBACK_API_BASE_URL`은 `http://127.0.0.1:4000`으로 설정한다. 기본 빌드 경로가 쓰기 제한이면 원본 `dist`를 보존하고 쓰기 가능한 격리 소스 사본에서 동일하게 빌드한다. 의존성 설치나 버전 변경 없이 기존 해시 기준선의 6,390개 `node_modules` 파일을 사용했다.

새 PostgreSQL 17 검사 클러스터를 loopback에서 시작한다. 기존 DB에는 연결하지 않는다. 현재 프로세스에 `HUB_INTEGRATION_TEST_OWNER_URL`을 검사 클러스터의 `integration_owner` 계정과 `/postgres`로 설정한다. 테스트가 고유 이름의 DB·런타임 계정을 추가한다. `HUB_INTEGRATION_CODEX_SESSION`에는 연결을 허용한 실제 Codex JSONL을, `HUB_INTEGRATION_RUST_EXE`, `HUB_INTEGRATION_CURL_EXE`, `HUB_INTEGRATION_BROWSER`에는 확인한 실행 파일의 절대 경로를 지정한다. [클라이언트 사용 방법](../integrations/project-clients.md).

```powershell
node --import tsx --test --test-force-exit --test-timeout=90000 tests/project-integration.e2e.test.ts
```

기존 회귀를 함께 재실행할 때는 Admin 빌드를 `node node_modules/vite/bin/vite.js preview apps/admin --host 127.0.0.1 --port 5174 --strictPort`로 실행한다. 별도 회귀 DB에 005까지 적용하고 `MAINTENANCE_DATABASE_URL`은 이 DB의 검사 계정, `NODE_ENV`는 `test`로 지정한다.

```powershell
node --import tsx --test --test-concurrency=2 --test-force-exit --test-timeout=120000 tests/auth.test.ts tests/auth-remaining.test.ts tests/feedback.test.ts tests/files.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts tests/handoff.test.ts tests/e2e.test.ts tests/widget.test.ts
```

## 리소스 및 남은 확인

- PostgreSQL은 배포처 SHA-256이 기록된 17.12-1 보관 파일을 대조한 뒤 추출했다. 일치한 바이너리와 자원을 실행 전에 다시 확인했다. 현재 Chrome 158.0.8127.108의 Google 서명과 curl 및 MSVC 링크 도구의 Microsoft 서명을 확인한 뒤 해당 버전의 SHA-256을 별도로 기록했다. Rustup 설치본은 로컬 해시로 확인했다. 기존 전체 자동 검증에 사용되는 Chrome 기준선은 유지했다. [리소스·산출물 SHA-256 기록](26-project-integration-resources.json).
- 기존 ZIP의 PowerShell 검사 명령은 `UnauthorizedAccess`로 종료 1이다. 별도 검사는 실제 ZIP의 표준 열기·자산 검증까지만 확인했다. 기존 묶음에서 해당 지점 이후의 세부 단계는 미실행이다.
- `README.md`와 기존 역할 설정 SQL은 현재 Windows 계정에서 쓰기 열기가 `UnauthorizedAccessException`을 반환했다. 사용법과 신규 역할에 필요한 권한 SQL은 [클라이언트 연동 문서](../integrations/project-clients.md)에 기록하고 `AGENTS.md`에서 연결했다.
- `pg_ctl -D <격리 경로> -m fast -w stop` 종료 0. 테스트 포트 종료를 확인하고 이번에 만든 `.local/project-integration-validation`만 삭제했다. 테스트 코드와 리소스 기록은 저장소에 남겼다.
- 실제 운영 DB, BoilerOps 원본, Git Push, 운영 배포는 이번 검증 범위에서 제외했다. 백업 설정은 유지했다.
