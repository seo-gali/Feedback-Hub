# Feedback Hub

> 웹 서비스 공통 피드백 위젯 및 중앙 처리 플랫폼  
> 분류: **Developer Tools / Developer Experience (DX)**

[그림으로 보는 Feedback Hub](docs/overview.html)에서 화면 예시와 단계별 흐름을 살펴볼 수 있습니다.

최근 검증 기준은 2026-11-27입니다. [문서·검증 결과 목록](docs/results/README.md)에서 기능별 결과와 남은 항목을 확인할 수 있습니다.

| 범위 | 기록된 상태 |
|---|---|
| Hub 작업 1~10·로컬 연동·운영 안정성 | 개별 검증 완료. 전체 테스트 통과를 뜻하지 않음 |
| BoilerOps 원본 적용 준비 | [원본 `git apply --check` 종료 0](docs/results/22-original-preflight.md). 실제 적용 없음 |
| 원본 Git 상태·전체 `npm test` | 소유권 검사로 작업 트리 전체 미확인. 전체 테스트 미통과 |
| 백업 | [로컬 백업·무결성·격리 복원 검증 완료](docs/results/19-scheduled-backups.md). 현 단계 작업 종료 |
| 운영 전환 | 외부 백업·예약·자동 삭제 보류. 실제 배포·롤백 미검증 |

원본 적용은 별도의 명시적 지시 후 진행합니다. 외부 백업 경로는 요청하지 않습니다. 최신 원본 검사와 전체 테스트 실패 분류는 [22번 결과](docs/results/22-original-preflight.md), 격리 사본 검증과 확정 패치는 [21번 결과](docs/results/21-original-integration-ready.md)를 따릅니다.

2026-11-21: 일반 사용자 환경에서 의존성 설치와 PostgreSQL 초기화가 성공했고, Codex에서도 전체 빌드·마이그레이션 재실행·환경 검사 6개·인증 검사 13개·API health·실제 Vite 개발 페이지를 확인했습니다. 앞선 esbuild 읽기 오류는 현재 재현되지 않지만 내부 원인은 미확정입니다. 상세 명령과 결과는 [구현·검증 기록](docs/results/01-implementation.md)을 참조합니다.

## 문서 읽는 순서

1. [전체 기획서](.project/plan.md) — 목표·기술 스택·범위·DB·인증·UI·완료 기준
2. [시스템 구조](docs/architecture/system.md) — 서비스 경계·호스트와 통신
3. [데이터·권한](docs/architecture/data-and-auth.md) — 사용자/담당자/프로젝트 격리
4. [화면 캡처](docs/architecture/capture-and-storage.md) — 이미지·DOM·HTML 보존 및 한계
5. [REST API](docs/contracts/api.md), [Widget SDK](docs/contracts/widget-sdk.md), [인수인계 ZIP](docs/contracts/handoff-zip.md)
6. [UI 설계](DESIGN.md), [Codex 작업](CODEX_TASK.md), [구현 지시](docs/instructions/01-implementation.md)

## 기술 선택

| 영역 | 선택 기술 |
|---|---|
| API | Node.js 26 / TypeScript / Express 5 |
| Admin | React 19 / Vite 7 |
| SDK | TypeScript / Web Components / Shadow DOM |
| DB | PostgreSQL 18.6 + `pg` |
| 인증 | Hub 로컬 세션 + 호스트 단기 JWT |
| 화면 저장 | rrweb-snapshot + 이미지 + 비공개 파일 저장소 |
| 실행 | npm Workspaces + DockSlate Docker Engine/Compose |

## 개발 실행

Windows PowerShell, Node.js 26.15.1, pnpm, DockSlate가 준비되어 있어야 합니다. Docker CLI가 DockSlate 엔진에 연결된 상태인지 먼저 확인합니다.

```powershell
docker context show
docker info --format '{{.ServerVersion}}'
docker compose version
.\scripts\setup.ps1
npm run db:check
npm run dev
```

| 접근 | 기본 주소 |
|---|---|
| Hub API 상태 | `http://127.0.0.1:4000/api/health` |
| Hub Admin | `http://127.0.0.1:5174` |
| Hub PostgreSQL | `127.0.0.1:55433` |
| BoilerOps(별도 실행) | `http://127.0.0.1:5173` |

- PostgreSQL은 **Hub 전용** Compose 프로젝트에서 실행. BoilerOps Kafka 컨테이너는 건드리지 않습니다.
- `.env`는 Git에 추가하지 않습니다. 기본 로컬 비밀값은 시작 스크립트가 생성합니다.
- API의 `DATABASE_URL`은 실행 전용 계정이고 `MAINTENANCE_DATABASE_URL`은 마이그레이션·관리자 생성·테스트 자료 준비용입니다. 신규 DB는 마이그레이션 뒤 [권한 SQL과 비밀번호 설정](docs/security/database-runtime-role.md)을 준비하고 `db:check` 통과 후 API를 시작합니다. 현재 로컬 환경의 분리와 실제 검증은 [완료 기록](docs/results/17-database-runtime-role.md)에 있습니다. 관리자 DB 계정으로 API를 실행하면 시작을 거부합니다.
- `npm run verify`: 프로젝트 파일 구조 검사만 수행.
- `npm run backup:plan` / `backup:create` / `backup:verify` / `backup:restore`: [백업 정책과 명령](docs/security/backups.md). 매일 03:00 Asia/Seoul·30일 정책을 설정했으며 외부 경로 미확정 상태에서 예약은 등록하지 않습니다. 복원은 항상 새 DB/경로만 생성하며 기존 백업을 삭제하지 않습니다. [실제 검증](docs/results/19-scheduled-backups.md).
- 요청량·저장량은 `.env.example`의 `RATE_LIMIT_IP_MAX`, `RATE_LIMIT_IP_WINDOW_SECONDS`, `RATE_LIMIT_USER_MAX`, `RATE_LIMIT_USER_WINDOW_SECONDS`, `PROJECT_STORAGE_LIMIT_BYTES`에 설정합니다. 승인된 초기값은 IP 300회/60초, 프로젝트·사용자 120회/60초, 프로젝트 2 GiB입니다. 누락 시 API가 시작되지 않습니다. 단일 프로세스 제한과 프로젝트 합산/재시도 정책은 [API 계약](docs/contracts/api.md)을 따릅니다.
- `npm run test:operational`: [격리 복원 DB 준비와 임시 권한](docs/results/18-operational-stability.md) 후 `OPERATIONAL_TEST_DATABASE`를 명시합니다. 실제 제한 계정·다중 연결을 사용하며 테스트 자료는 보존합니다. 일반 회귀 테스트는 테스트 전용 한도를 사용합니다.
- `npm run test:environment`: Node 26에서 추가 패키지 없이 환경 설정·설정 실패 처리를 검사. API 통합 테스트나 E2E를 대신하지 않습니다.
- `npm run test:auth`: 실제 로컬 PostgreSQL에서 인증·JWT·프로젝트 격리를 검사. 테스트 생성 데이터는 외부 트랜잭션 안에서만 유지하고 롤백하며 기존 데이터 삭제·초기화는 하지 않습니다.
- `npm run test:client-env`: 실제 `.env`를 읽지 않고 가짜 검사값으로 Admin·Widget 브라우저 빌드에 서버 환경 값이 포함되지 않는지 확인. 산출물 파일을 덮어쓰지 않습니다.
- `npm run test:auth:remaining`: 세 테스트 계정·두 프로젝트의 추가 권한 검사 및 실제 Chrome 로그인/로그아웃 검사.
- `npm run test:feedback`: 실제 DB/API와 Admin 브라우저에서 접수·필터·객체 권한·관리자 변경·버전 충돌을 검사.
- `npm run test:widget`: 실제 loopback HTTP 테스트 호스트와 API/DB·Chrome에서 React/HTML 동일 SDK 번들, 초안·재시도·컨트롤러 정리를 검사. 별도 서비스 저장소를 생성하지 않습니다.
- `npm run test:files`: 이미지 형식/용량·객체 권한·DOM 마스킹·파일 해시·변조 차단을 실제 API/DB에서 검사. Widget 검사는 부분 업로드 재시도와 Admin 격리 열람도 포함합니다. [상세 결과와 수집 한계](docs/results/05-capture-and-files.md)를 확인하세요.
- `npm run test:comments`: 실제 DB/API에서 공개/내부 권한·프로젝트/공개 참여자 멘션·작성자 ID·이력을 검사. Widget 브라우저 검사에는 Admin과 의뢰자의 공개 대화·내부 미노출·초안 유지도 포함합니다.
- `npm run test:notifications`: 실제 DB/API에서 알림 우선순위·중복/자기 알림 제외·수신자 격리·저장 실패 롤백을 검사. 브라우저 검사는 알림 필터/읽음과 오래된 댓글 위치 이동을 포함합니다.
- `npm run test:workflow`: 상태 순서·본인 재요청·이전 자료 관계 보존·version 충돌·알림 장애 롤백을 검사. Widget 브라우저 검사에는 실제 관리 상태 변경→의뢰자 재요청→재검토가 포함됩니다.
- `npm run test:handoff`: 표준 ZIP 해제·파일별 해시·민감/내부 자료 제외·권한·수동 증빙·변조 거부를 검사합니다.
- `npm run test:e2e`: 빌드된 Admin과 SDK를 임시 loopback HTTP 서버에서 실행해 전체 업무 흐름과 세 Hub 계정·두 프로젝트·요청자 JWT 격리를 검사합니다. 앱 개발 서버와 별개이며 로컬 PostgreSQL은 실행 중이어야 합니다.
- `npm run check:client-secrets`: 현재 Admin·Widget 산출물과 실제 서버 비밀값을 프로그램 안에서 대조하고 값은 출력하지 않습니다. 알려진 표현만 검사하며 모든 유출 경로에 대한 감사는 아닙니다.
- 설정 스크립트는 Docker 연결을 먼저 확인하고, 프로젝트 내부 `.local/npm-cache`를 사용해 기존 의존성을 lock 파일 생성 없이 설치하며 PostgreSQL의 정상 상태를 기다린 후 마이그레이션합니다.
- `npm test`: 외부 리소스/Chrome 해시 → 전체 빌드·타입 → 위 API/브라우저·환경 검사 → 실제 비밀값 대조·구조·해시 검증기 자체 검사 순서로 실행하며 실패 시 중단합니다. 기존 인증/CRUD/Widget 브라우저 회귀에는 실행 중인 Admin 개발 서버(기본 5174)가 필요합니다. 신규 전체 E2E는 빌드 결과를 독립적으로 실행합니다. 설치된 기존 Chrome 경로와 .env의 로컬 DB 설정이 필요하며 설치/다운로드/DB 초기화를 하지 않습니다.

외부 리소스는 `AGENTS.md` 4절에 따라 해시를 기록하고 실행/참조 직전에 검증합니다. 현재 설치의 기준선·검증 명령은 [작업 2 기록](docs/results/02-auth-verification.md)에 있습니다. 해시 불일치 시 실행을 중단하며 기준선을 덮어쓰지 않습니다. 브라우저 테스트는 해시를 기록한 기존 Chrome을 사용하며 새 브라우저를 다운로드하지 않습니다. [작업 3 결과](docs/results/03-feedback-crud.md)에 실패 이력과 최종 검증을 기록했습니다.

`.env`에 `ADMIN_ID`와 `ADMIN_PW`를 설정했다면 아래 명령으로 최초 관리자를 생성합니다. 두 값이 모두 필요하며 비밀번호는 12~128자입니다. CLI가 서버에서만 읽고 값을 출력하지 않습니다.

```powershell
npm run admin:bootstrap
```

환경 설정 대신 일반 터미널에서 비밀번호를 숨김 입력할 수도 있습니다.

```powershell
npm run admin:bootstrap -- admin "관리자"
```

이미 로컬 계정이 있으면 반복 생성하지 않습니다. 생성 후 `.env` 값을 바꿔도 DB의 기존 비밀번호를 자동 변경하지 않습니다. 생성 후 `http://127.0.0.1:5174`에서 로그인할 수 있습니다. 코드에는 기본 관리자 계정이나 비밀번호를 넣지 않았습니다.

## 저장소 구조

```text
apps/api                 Express · SQL · 인증/권한 · 파일 관리
apps/admin               React 중앙 관리 화면
packages/widget          프레임워크 비종속 위젯
packages/contracts       API/Admin/Widget 공통 타입
docs/architecture        상세 기술 설계
docs/contracts           REST·SDK·ZIP 계약
docs/instructions        구현·완료 지시
docs/integrations        BoilerOps·DockSlate 경계
docs/results             실제 테스트 결과
.project/plan.md         Notion 기획서 원본
```

## 실제 연동 저장소

- [BoilerOps Agent](https://github.com/seo-gali/boiler-ops-agent): 첫 번째 연동 대상. React UI에 위젯만 설치하고 FastAPI에서 별도 피드백 JWT 발급. 원본 Kafka/WebSocket/모델 로직 유지.
- [DockSlate](https://github.com/seo-gali/dockslate): 로컬 Docker Engine/Compose 관리. Feedback Hub 소스코드에는 직접 통합하지 않음.

Hub 작업 1~10과 별도 BoilerOps 후보의 로컬 피드백 연동은 검증했습니다. 명령·종료 코드·실패 이력은 [구현 결과](docs/results/01-implementation.md)에 기록하며 운영 배포 완료를 뜻하지 않습니다.

## 주석 정리

직접 작성 코드의 새 주석은 `npm run lint:comments`로 차단합니다. 적용된 SQL의 기존 13개만 기준선으로 보존하며, 삭제 후 `npm run comments:prune`으로 기준선을 줄입니다. `npm run comments:inventory`로 목록을 확인하고 `/delete-comment` 요청 시 [저장소 스킬](skills/delete-comment/SKILL.md)을 사용합니다. [개별 분류·ADR·이슈·실제 검증](docs/results/16-comment-review.md)에 정리 내역을 기록했습니다.
