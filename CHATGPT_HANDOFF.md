# Feedback Hub 작업 인수인계

2026-12-20 기준 · `main` · 문서 갱신 전 커밋 `40a52b5` · 로컬 검증 단계

**다음 작업은 Admin 개발 서버의 Vite 파일 읽기 오류를 분리해 확인하는 것을 권장한다.** 화면 확인은 [README의 API dev와 Admin preview](README.md#로컬에서-실행하기)로 계속할 수 있다. 그다음 현재 환경에서 실제 Codex 세션과 Rust 접수를 별도로 검증한다. BoilerOps 원본 적용과 운영 배포는 보류 중이다.

## 1. 어디까지 확인했나

| 항목 | 확인한 사실 | 남은 일 |
|---|---|---|
| Hub 기본 기능 | 웹 Widget과 네이티브 접수, 같은 보드의 담당자·댓글·멘션·알림·상태·ZIP 구현. 12월 20일 전체 회귀 34/34와 별도 DB 권한 검사·회수 통과 | 다음 수정 후 새 검증 결과와 권한 회수 기록 확인 |
| 로컬 실행 | 12월 20일 API 상태와 기존 Admin 빌드의 루트가 각각 HTTP 200을 반환 | 병렬 개발 서버는 두 번 실패. 두 번째 실행에서 Vite 의존성 최적화 중 파일 읽기 실패 확인 |
| 프로젝트 통합 | 12월 8일 실제 Codex와 컴파일한 Rust 예제로 격리 E2E 통과 | API 모듈 분리와 Node 26·PostgreSQL 18 전환 후 같은 흐름 재검증 |
| DB·백업 | PostgreSQL 18.6으로 전환하고 005 적용. 12월 18일 격리 복원에서 테이블 17개의 스키마와 데이터 일치 | 당시 첨부는 0건. 외부 저장소 미설정, 예약 백업·30일 보존 삭제 비활성 |
| BoilerOps | 격리 연동과 Kafka·AI 회귀 기록 보유. 원본 v3 패치 적용 가능성 검사 통과 | 당시 원본 Git 상태 확인은 소유권 문제로 종료 128. 원본 전체 회귀와 운영 배포·롤백 미확인 |

근거는 [누적 실행 기록](docs/results/01-implementation.md), [DB 전환](docs/results/29-docker-storage.md), [자동화 실행 결과](docs/results/31-workflow-ops.md)에 있다. 12월 8일과 13일의 ZIP 검사 실패 이후 [Node 26에서 원래 ZIP 검사도 통과](docs/results/30-node26-verification.md)했다.

## 2. 작업 시작과 화면 확인

저장소 루트에서 [작업 지침](AGENTS.md)과 [기획서](.project/plan.md)를 확인한다. 이 PC의 기준은 Node.js 26.15.1 이상 26.x, pnpm, PostgreSQL 18(`127.0.0.1:55433`)이다. 기존 의존성과 [실행·관리 계정](docs/security/database-runtime-role.md)이 준비된 환경을 전제로 한다.

- 새 작업은 `pnpm context --start` 후 `pnpm preflight`를 실행한다. 이어서 작업할 때는 `pnpm context`로 기존 비교 기준을 유지한다. 도구나 DB가 바뀌면 사전 점검을 다시 한다.
- `git status --short --branch`로 기존 변경을 확인한다. 해시가 누락되거나 다르면 해당 리소스 사용을 중단한다. 캐시를 지우거나 기대값을 바꾸지 않는다.
- `pnpm env:test`와 `pnpm dev:check --start`는 PostgreSQL 17 호환성 검사다. 17의 원본 볼륨과 덤프는 보존한다. 17은 004까지만 적용된 상태다.

**터미널 1**에서 DB 확인이 성공하면 API를 켜 둔다.

```powershell
pnpm --filter @feedback-hub/api db:check
pnpm --filter @feedback-hub/api dev
```

**터미널 2**에서 첫 실행이거나 화면 코드가 바뀌었으면 빌드한 뒤 미리보기를 연다. 최신 빌드가 있다면 첫 줄은 생략한다.

```powershell
pnpm --filter @feedback-hub/admin build
pnpm --filter @feedback-hub/admin preview --host 127.0.0.1 --port 5174 --strictPort
```

[API 상태](http://127.0.0.1:4000/api/health)와 [관리 화면](http://127.0.0.1:5174)을 확인한다. 두 서버가 실행 중이면 `pnpm doctor`로 진단할 수 있다. HTTP 200은 연결 확인까지만 의미한다.

## 3. 다음 작업과 완료 기준

### ① Admin 개발 서버 오류 분리

1. 직접 띄운 preview를 종료하고 5174가 비었는지 확인한다. API를 유지한 채 별도 터미널에서 `pnpm --filter @feedback-hub/admin dev --strictPort`를 실행한다.
2. 단독 실행도 실패하면 최초 오류 코드, 읽지 못한 경로, 해당 파일의 존재 여부와 실행 계정의 읽기 권한을 확인한다. 단독 실행이 성공하면 직접 띄운 두 서버를 종료한 뒤 병렬 실행 때의 작업 경로·옵션·파일 접근 차이를 비교한다. [기존 두 번의 실패](docs/results/01-implementation.md)를 포함해 동일 검사가 세 번 실패하면 중단하고 근거를 남긴다.
3. **완료 기준**은 개발 서버에서 로그인 화면이 표시되고 새로고침 후에도 오류 없이 열리며 API 상태가 정상인 것이다. 단독·병렬 결과를 구분한다. 병렬 실패를 재현하지 못했다면 원인 미확정으로 기록한다.

### ② 실제 Codex·Rust 통합 E2E

[통합 지시서](docs/instructions/03-project-integration.md), [클라이언트 사용법](docs/integrations/project-clients.md), [테스트 코드](tests/project-integration.e2e.test.ts)를 함께 본다. [26번 기록](docs/results/26-project-integration.md)의 Node 24·PostgreSQL 17은 당시 환경이다. 이번 목표는 Node 26과 격리된 PostgreSQL 18에서 재현하는 것이다.

- **격리 DB** — 이 테스트는 직접 DB와 역할을 만들며 자동 삭제하지 않는다. 평소 쓰는 Hub DB와 전체 회귀용 DB를 피하고 별도 검사 클러스터를 준비한다. `HUB_INTEGRATION_TEST_OWNER_URL`은 `127.0.0.1`, 명시한 포트, `integration_owner` 계정, `/postgres` 경로를 요구한다.
- **입력** — 사용자가 선택한 실제 세션 JSONL만 `HUB_INTEGRATION_CODEX_SESSION`에 지정한다. 해시를 확인한 Rust 예제·curl·Chrome의 절대 경로를 각각 `HUB_INTEGRATION_RUST_EXE`, `HUB_INTEGRATION_CURL_EXE`, `HUB_INTEGRATION_BROWSER`에 설정한다. 세션 본문·비밀번호·접속 문자열·HTTP 본문은 기록하지 않는다.
- **화면** — Admin 빌드와 테스트의 `VITE_FEEDBACK_API_BASE_URL`을 `http://127.0.0.1:4000`으로 맞춘다. 테스트가 빌드 결과와 API를 임시 서버에서 직접 제공한다.

```powershell
node --import tsx --test --test-force-exit --test-timeout=90000 tests/project-integration.e2e.test.ts
```

**완료 기준**은 종료 0과 아래 사용자 흐름의 통과다. 환경이 준비되지 않은 항목은 미실행으로 남긴다.

- 005 적용 후 기존 피드백이 유지되고, 같은 버전의 동시 수정 두 건 중 한 건만 저장된다.
- Codex 세션을 두 번 등록해도 한 건만 표시된다. 금지 필드는 400, 비소속 사용자의 등록은 403으로 거부된다.
- Rust로 같은 제출 ID를 전송하면 최초 201, 재시도 200이고 피드백은 한 건이다. 웹과 네이티브 접수가 같은 보드에 표시되며 첨부·상태 변경·ZIP 해시 검사를 통과한다.

### ③ 별도 승인이 필요한 작업

- **BoilerOps** — [원본 사전 점검](docs/results/22-original-preflight.md)을 읽고 소유자 계정에서 작업 트리 상태부터 확인한다. 반영 전 `node scripts/workflow.mjs boilerops '<원본 경로>' 'packages/widget/dist/widget.iife.js'`로 v3 패치·SDK·SRI·Git 상태를 대조한다. 소유권 검사를 우회하거나 자동 적용하지 않는다. 승인 후에도 [실제 브라우저와 기존 기능 회귀](docs/instructions/02-boiler-ops-integration.md)가 별도로 필요하다.
- **운영·Git** — 운영 배포·롤백, 원격 푸시, 데이터 삭제·초기화, [백업 정책](docs/security/backups.md) 변경은 별도 명시적 승인 범위에서만 진행한다. DockSlate 소스와 기존 컨테이너·볼륨을 보존한다.

## 4. 수정 후 검증과 인계

1. `pnpm verify:changed`로 변경 범위를 검사한다. 실패하면 `pnpm diagnose --verify`로 원인을 확인하고 수정한 뒤 `pnpm verify:retry`를 실행한다. `pnpm report --verify`로 기록하고 `pnpm clean:temp`로 잔여물을 조회한다.
2. [기존 격리 DB](docs/results/30-node26-verification.md)가 로컬 `.env`의 `OPERATIONAL_TEST_DATABASE`에 지정되어 있는지 확인한다. 직접 실행한 Admin을 종료해 5174를 비운 뒤 `pnpm verify:full`을 실행한다. 이 명령이 임시 권한 부여·회수와 Admin 기동·종료를 처리한다.
3. 종료 0, 실패·미실행 0건, `.local/workflow/session-<이번 UUID>.json`의 `verified`, `permissions`, `revoked`가 모두 `true`인지 확인한다. 권한 회수가 불확실하면 재실행 전에 해당 격리 DB의 잔여 권한을 점검한다.
4. `pnpm clean:session`으로 목록을 보고 `pnpm clean:session <이번 UUID>`로 이번 임시 자료만 정리한다. 결과 JSON과 보고서는 유지한다. 별도 통합 E2E의 DB·역할은 이 명령의 정리 대상에 포함되지 않는다.
5. [구현 결과](docs/results/01-implementation.md)에 변경 파일, 명령·종료 코드, 확인한 동작, 실패·재시도, 미실행 범위와 증거 경로를 남긴다. 전체 회귀와 실제 Codex·Rust E2E, BoilerOps 원본 검증은 각각 판정한다.

## 코드와 계약을 찾는 곳

| 작업 | 코드 | 기준 문서 |
|---|---|---|
| 세션·프로젝트 접근·접수·첨부 | `apps/api`, `packages/contracts` | [REST API](docs/contracts/api.md) · [데이터와 권한](docs/architecture/data-and-auth.md) |
| 프로젝트 대시보드·피드백 보드 | `apps/admin` | [시스템 구조](docs/architecture/system.md) |
| 웹 캡처·민감정보 가림 | `packages/widget` | [Widget SDK](docs/contracts/widget-sdk.md) |
| 인수인계용 ZIP·회귀 검증 | `apps/api`, `scripts`, `tests` | [ZIP 계약](docs/contracts/handoff-zip.md) · [검증 자동화](docs/results/31-workflow-ops.md) |
