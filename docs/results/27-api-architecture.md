# API 모듈 분리 검증

## 별도 검증 도구

기존 설치 파일의 새 버전을 Windows Authenticode로 확인했다. 각 서명 상태는 Valid다. 아래 SHA-256은 로컬에서 계산했다. 기존 02·26번 기준선은 보존한다.

|출처와 설치 파일|버전|바이트|SHA-256|서명자|
|---|---|---:|---|---|
|https://nodejs.org/dist/v26.15.0/win-x64/node.exe · C:\nvm4w\nodejs\node.exe|26.15.0|99943752|0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73|OpenJS Foundation|
|https://www.google.com/chrome/ · C:\Program Files\Google\Chrome\Application\chrome.exe|159.0.8154.59|4801176|7F26A37051AC798BBE82B870F1EB7743634AE79902C635F30235C96451B203D4|Google LLC|

URL은 배포처이며 설치 당시의 다운로드 경로는 미확인이다. 프로젝트 실행 기준은 Node 24다. 로컬 NVM에는 26.15.0만 있으며 Node 24.22.1 공식 배포처의 HEAD 요청은 연결 실패했다.

추가 ZIP 대조 도구는 Windows 기본 제공 tar.exe(https://learn.microsoft.com/windows-server/administration/windows-commands/tar) 3.8.9, C:\Windows\System32\tar.exe, 92264바이트, SHA-256 A3AC62FD4CDF619A7C53F71CA3FE5FB42F72020975670FF29AFE3603F6416A8E, Microsoft Windows 서명 Valid다. 격리 환경에서만 사용한다.

## 적용 파일과 동작

- `apps/api/src/app.ts`, `projects.ts`에서 기본 목록·검색·구성원 조회를 프로젝트 라우터로 통합했다. 로그인·내 정보가 같은 목록 함수를 쓴다.
- `feedback-access.ts`, `asset-storage.ts`, `notification-writes.ts`를 추가했다. `feedback.ts`, `files.ts`, `comments.ts`, `handoff.ts`, `notifications.ts`, `workflow.ts`, `scripts/backup.mjs`의 호출 경로를 바꿨다. 기존 DB 연결·잠금과 알림 트랜잭션을 유지했다.
- `apps/admin/src/styles.css`에서 상단 메뉴와 알림 패널 위치를 수정했다. `tests/auth.test.ts`는 기본 응답·대시보드·검색·비소속 프로젝트를, `tests/project-integration.e2e.test.ts`는 같은 버전으로 동시에 수정하는 상황을 확인한다. `tests/notifications.test.ts`는 분리한 기록 함수를 사용한다.
- `docs/architecture/system.md`, `docs/architecture/index.html`, 이 문서와 `01-implementation.md`를 갱신했다. API 계약·SQL·인증·백업 정책 변경은 없다.

## 실행 결과

2026-12-13 KST. 02번 매니페스트 SHA-256 d616f32f268911741c89df42a58667846880691025acef1bb55935cafd09de19의 패키지 파일 6,390개와 26번 매니페스트 SHA-256 d971fa97c626cba49698fbfa605f2b5d262072d43a6cd271de4bcd1286bf8021의 PostgreSQL 파일을 대조했다. 격리 사본은 `.local/architecture-check/hub`이며 API 소스 해시가 작업 트리와 일치했다.

| 명령 | 종료 | 관찰 결과 |
|---|---:|---|
| `node scripts/workflow.mjs verify` | 1 | 도구·브라우저 기준선 불일치, OPERATIONAL_TEST_DATABASE 미지정. 후속 단계 미실행. `.local/workflow/verify-2026-12-12T16-13-25.682Z-75299f31-70f0-4bb3-80e7-22b1f740c47f.json` |
| `node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json` | 2 → 격리 0 | 원본 dist 기존 파일 쓰기 EPERM. 신규 출력 일부 생성. 격리 사본에서 같은 설정으로 빌드 성공. 기존 dist로 실행 시 재빌드 필요 |
| `node node_modules/typescript/bin/tsc -p <각 tsconfig.json> --noEmit`, `node node_modules/vite/bin/vite.js build <대상>` | 0 | Contracts·Widget·Admin 타입 및 Widget·Admin 번들 통과. Admin 500 kB 초과 경고 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop <tests/*.test.ts 파일 목록>` | 0 | 전체 타입과 동시 수정 검사 추가 후 해당 파일 재검사 |
| `node scripts/check-source-language.mjs`, `node scripts/verify-scaffold.mjs` | 0, 0 | 표기·구조 검사 |
| `node scripts/check-comments.mjs` | 1 | PowerShell이 comment-tokens.ps1 실행 거부. 정책 유지 |
| `initdb -U integration_owner --auth=scram-sha-256 -E UTF8 --locale=C -D <격리 경로> --pwfile=<임시 파일>`, `postgres -D <격리 경로> -h 127.0.0.1 -p 55434`, `node --import tsx apps/api/scripts/migrate.ts` | 0 | PostgreSQL 17.12. initdb 제한 토큰 경고 후 초기화 성공. 001~005 적용. pg_ctl stop과 미리보기 종료 0 |
| `node --test tests/backup.test.mjs` | 1 → 재시도 실패 → 0 | 사본에 검증 매니페스트와 CLI가 읽는 .env가 빠져 있어 매니페스트와 빈 .env를 준비했다. 기존 3건 통과. 실제 운영 백업 미실행 |

### API와 브라우저

검사 명령은 `node --import tsx --test --test-concurrency=2 --test-force-exit --test-timeout=120000 <대상 파일>`이다. 26번의 격리 DB 절차를 따르고 NODE_ENV=test, Admin 미리보기 127.0.0.1:5174, API 기준 주소 http://127.0.0.1:4000을 사용한다. 아래 이름은 tests/ 아래의 .test.ts 파일이다.

- auth, feedback, files, comments, notifications, workflow, handoff 첫 실행 47건 중 43건 통과, 종료 1. 기본 프로젝트 응답·검색·권한, 파일 변조 차단, 알림 실패 시 롤백을 확인했다. Admin 시작 전 로그인 실패 및 read-zip.ps1 실행 거부와 상위 검사 실패가 포함된다.
- auth-remaining, widget, feedback 묶음 21건 중 16건 통과, 종료 1. JWT 시각 관련 묶음은 개별 재실행 6/6 통과, 종료 0. 최초 원인 미확정. feedback은 최종 화면으로 6/6 통과, 종료 0.
- e2e 첫 실행은 알림 단계 시간 초과, 종료 1. Playwright 위치 측정에서 1280px 화면의 알림 패널 시작점이 -341px였다. 수정 후 1280·800·320px에서 각각 848·368·12px로 확인했다. 격리 사본의 누락된 ZIP 템플릿도 복사했다.
- 원본 PowerShell ZIP 검사가 차단되어 격리 사본의 tests/helpers/archive.ts에서만 tar -tf로 목록을 읽고 tar -xOf로 각 항목을 읽었다. handoff, widget, e2e, zip 총 18건 중 17건 통과, 종료 1. 실제 접수·화면 마스킹·멘션·읽음·재요청·ZIP 다운로드와 해시·다른 프로젝트 차단·로그아웃 세션 거부를 확인했다. 한글 파일명 개별 추출이 실패했다. 같은 ZIP을 .NET ZipFile.OpenRead로 읽어 한글·빈 파일·바이너리 3건의 이름과 SHA-256을 대조했다. 종료 0. 원래 ZIP 검사 통과 판정은 보류한다.
- project-integration.e2e의 Codex 연결 직전까지를 별도 사본에서 실행해 구 데이터, 권한, 브라우저 등록·수정·검색을 확인했다. 동시 수정 추가 후 브라우저 시작 전까지 별도 실행했다. 각 종료 0. 동일 버전 요청에서 200과 409가 한 건씩 발생했고 검색에 승자만 반영됐다. 전체 재현은 [26번 절차](26-project-integration.md)를 따른다.
- Node 24에서의 전체 검증, 이번 변경 이후 실제 Codex·Rust와 별도 BoilerOps 연동 회귀는 미확인이다. 격리 검증 결과를 운영 반영 근거로 사용하지 않는다.
