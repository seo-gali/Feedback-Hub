# 2026-12-23 장애 복구와 권한 검증

로컬 Windows, Node 26, pnpm 12.26.0, PostgreSQL 18, Chrome 159.0.8154.110에서 확인했다. 운영 배포나 외부 서비스 변경은 하지 않았다.

## 수정 범위

| 위치 | 동작과 확인 범위 |
|---|---|
| apps/api/src/index.ts, db.ts | 풀과 트랜잭션 연결의 오류를 처리하고 손상된 연결을 폐기한다. 격리 DB 앞의 테스트 소켓만 끊었다. 유휴 연결과 트랜잭션 연결을 각각 끊은 뒤 같은 API의 상태 확인이 200이었다. 실패한 쓰기는 자동 재시도하지 않는다. |
| app.ts, login-limit.ts, .env.example | 로그인은 IP와 계정 양쪽에서 15분간 20회로 제한한다. 다른 계정의 성공으로 실패 기록이 사라지지 않는다. 허용된 출처의 429, 문자셋 415, 없는 경로 404를 검사했다. |
| packages/contracts/src/snapshot.ts, apps/api/src/redaction.ts, packages/widget/src/capture.ts 및 index.ts | 외국인등록번호, 전화번호 표기 변형과 카드번호 가림을 보강했다. 편집 영역을 제외하고 버튼과 링크는 정적 구조에 남긴다. 임의 이미지 속 문자까지 자동 탐지하지 않는다. |
| feedback.ts, handoff.ts, ADR 0004 | 같은 제출 ID로 다른 내용을 보내면 409다. ZIP 파일 읽기와 압축 전에 행 잠금을 해제하고 기록 전 권한을 다시 확인한다. ZIP 회귀를 통과했으며 잠금 시간은 별도 측정하지 않았다. |
| projects.ts, sql/006_project_members.sql, Admin ProjectDashboard.tsx | 프로젝트 관리자가 구성원 추가에서 기존 계정을 연결하거나 새 일반 계정을 등록한다. API에서 비관리자 차단, 중복, 신규 회원 로그인과 역할을 확인했다. 새 폼의 전체 입력 흐름은 브라우저에서 별도로 검증하지 않았다. |
| Admin api.ts, App.tsx, FeedbackBoard.tsx, NotificationBell.tsx, ReviewedImage.tsx | 세션 만료 시 로그인 복귀, 비밀번호 표시, 포커스 이동과 접근 가능한 이름을 보완했다. |
| AGENTS.md, docs/index.html, board.css, overview.html | 접근성 검수 지시와 키보드 탐색 보강. Chrome에서 Tab과 Enter로 본문 이동, Space로 목록 전환, 상세 열기와 닫기 후 포커스 복귀, 접근성 트리의 검색 이름, 소개 4단계 전환을 확인했다. 실제 스크린리더와 전체 접근성 적합성은 미검증이다. |
| package.json, 각 앱과 Widget의 package.json, pnpm-workspace.yaml, pnpm-lock.yaml, scripts/workflow-hub.mjs 및 workflow-ops.mjs | 내부 참조 workspace:*, 잠금 설치와 새 무결성 목록, 격리 DB의 함수 권한 부여와 회수 반영. 기존 해시 이력 유지. |
| tests/auth.test.ts, auth-remaining.test.ts, feedback.test.ts, files.test.ts, widget.test.ts, recovery.e2e.test.ts | 회귀 시나리오 보강. 추적된 tests/.setup-fixture-pldnY9/scripts/setup.ps1을 삭제하고 .gitignore에 테스트 잔여물 제외 규칙을 추가했다. |

## 실행 증거

| 명령 또는 검사 | 종료 상태와 결과 |
|---|---|
| pnpm install --lockfile-only --ignore-scripts --reporter=append-only | 처음에 추가한 fetch-retries 옵션은 종료 2로 거부됐다. 옵션 제거 후 잠금 파일 생성 확인. 생성 명령 종료 코드는 미확인이다. |
| pnpm install --frozen-lockfile --ignore-scripts | 격리 폴더에서 종료 0. 204개 패키지, 6,403개 파일 검사. 격리본의 TypeScript 4개 패키지 빌드와 Vite Admin 및 Widget 빌드, Argon2 해시와 검증 종료 0. |
| pnpm verify:full | 첫 실행에서 3단계 통과 후 격리 DB 기존 권한 충돌로 검증 단계 종료 1. 006의 자동 부여 조건을 좁히고 새로 생긴 임시 권한을 회수했다. 두 번째는 14단계 통과 후 테스트 타입 검사 종료 2. 타입 수정 후 별도 브라우저 검사에서 위젯 모바일 호스트 버튼과 상태 선택자 문제 4건을 확인해 테스트를 수정했다. |
| pnpm verify:full 최종 | 종료 0. 34단계 통과, 실패 0, 미실행 0. DB 권한 별도 검사 통과와 임시 권한 회수 확인. |
| pnpm --filter @feedback-hub/api db:migrate | 종료 0. 127.0.0.1의 개발 DB 55433에서 001~005 적용 상태를 확인하고 006만 적용했다. 실행 계정의 함수 실행 허용, 구성원 및 자격 증명 테이블 직접 INSERT 불허 검사 종료 0. |
| Chrome Playwright 공개 페이지 검사 | 해시 대조 후 로컬 파일로 실행, 종료 0. 공개 서버 배포 상태 검사는 제외했다. |
| node node_modules/tsx/dist/cli.mjs --test tests/recovery.e2e.test.ts | 전체 회귀 후 테스트 관찰자를 errorMonitor로 변경했다. 테스트가 오류를 대신 처리하지 않는 상태에서 격리 DB로 재실행해 2개 통과, 건너뜀 0, 종료 0. 테스트 tsc --noEmit도 종료 0. 이 변경 후 전체 회귀는 반복하지 않았다. |
| pnpm clean:session 및 이번 세션 3개 정리 | 모두 종료 0. 격리 설치 사본도 연결 대상 확인 후 정리했다. 검증 기록은 보존했다. |

전체 실행 원본은 로컬 .local/workflow/verify-2026-12-22T22-59-21.607Z-613c26e0-a859-4ad9-9054-5fbda06e2b6b.json과 report-a590a22d-32f3-4c09-b6a3-395178d25dbc.md에 있다. 재현할 때는 [검증 절차](31-workflow-ops.md)에 따라 006까지 적용한 기존 격리 DB에서 pnpm verify:full을 실행한다.

[Chrome 이전 목록](34-browser-active.json), [승인된 12월 21일 구성요소](34-browser-final.json), [패키지 출처 및 해시](35-pnpm-resources.json)를 보존했다.

## 적용 전 유의점

프록시 키가 없으면 루프백 사용자는 여전히 IP 한도를 공유한다. [API 계약](../contracts/api.md)의 서버 전용 설정으로 테스트 프록시에서 잘못된 키의 한도 우회 차단과 두 IP의 독립 집계를 확인했다. 실제 호스트 프록시 설정은 변경하지 않았다. 제한 기록은 프로세스 메모리에 있어 재시작 시 초기화된다.

## 12월 23일 후속 확인

- `pnpm context`로 작업을 재개했다. `pnpm preflight` 종료 0. 기존 PostgreSQL 18과 Chrome, Node, Docker, Git 무결성을 확인했다.
- `tests/auth-remaining.test.ts`의 Chrome 검사에서 구성원 추가 메뉴가 두 번 나타나 두 차례 종료 1이었다. 개발 활동이 갱신될 때 기술 정보 영역과 구성원 폼이 동일한 React 키를 사용했다. `apps/admin/src/ProjectDashboard.tsx`의 키 분리 후 Admin 빌드와 격리 DB에서의 브라우저 검사 모두 종료 0. 500 kB 초과 번들 경고는 남아 있다.
- 관리자 로그인 후 프로젝트 메뉴에서 Enter로 구성원 추가를 열고 Tab으로 계정 선택에 진입했다. 기존 계정 연결 201, 같은 계정 재등록 409, 새 계정 등록 201, 비밀번호 입력칸 제거, 로그아웃 후 새 계정 로그인과 관리 메뉴 비노출을 확인했다. 테스트 데이터는 롤백했다.
- Chrome DevTools Protocol의 Accessibility.getFullAXTree와 Playwright 검사 종료 0. 320px 및 1280px에서 체험 보드 26개와 27개, 소개 페이지 각각 17개의 검사 대상에 접근 가능한 이름이 있었다. 두 페이지 모두 한국어 언어 지정, h1 한 개, alt 누락과 양수 tabindex 및 가로 넘침 0건을 확인했다. 직접 음성을 들을 수 없는 환경이며 이 검사만으로 전체 접근성 적합성을 판정하지 않는다.

### 호스트 IP 분리 재현

[후속 패치](boiler-ops-proxy-after-v3.patch)는 v3 적용 후의 BoilerOps Vite 설정 전용이다. 원본과 v3 패치는 변경하지 않았다. [기존 해시](21-patch-manifest.json)와 대조한 후보의 frontend/vite.config.ts 및 frontend/feedback-proxy.ts를 격리 복사했다. `git apply --check`와 격리 사본에 대한 `git apply` 모두 종료 0. 변경된 설정의 SHA-256은 `aa15ea84a06e81f3913612415a3520a5490ad65350d83b8ad24efc7f0a847626`이다.

1. 서버 두 곳에 같은 무작위 FEEDBACK_PROXY_SECRET을 런타임으로 제공한다. 브라우저에 제공하지 않는다. 이 검사에는 임시 키만 사용했다.
2. `node --import tsx`로 패치된 설정의 proxy 블록과 실제 feedbackSessionGuard를 Vite 미들웨어에 연결했다. 세션 확인 서버만 테스트 응답으로 대체했다. 잘못된 세션은 Hub 도달 전에 401이었다.
3. 실제 Hub API에 테스트 한도 5회/10초를 설정했다. 서로 다른 소켓 출발 주소 127.0.0.1과 127.0.0.2에서 /feedback-api/v1/auth/me로 각각 6회 요청했다. 매 요청에 위조 IP와 키, 테스트 쿠키를 보냈다. 쿠키 제거와 서버 키 대체를 확인했다. Hub 로그인 쿠키가 없어 각 주소에서 처음 5회는 401, 6회는 429였다. 검사 종료 0.

운영 호스트, 실제 BoilerOps 로그인 서버 및 Caddy 경유는 미검증이다. 앞단에 프록시가 더 있으면 Vite에서 보이는 주소는 그 프록시 주소가 된다. 실제 서버에는 키나 패치를 적용하지 않았다.
