# 운영 안정성 보완 — 2026-11-25~26

요청량 제한·프로젝트 논리적 저장량 제한·댓글 재전송 중복 방지를 구현하고 실제 API 및 Admin/Widget 브라우저 검증을 통과했다. 기존 인증·DB 실행 역할을 유지했다. 전체 `npm test` 성공이나 운영 배포 완료를 뜻하지 않는다.

## 승인된 정책과 적용

| 설정 | 로컬 초기 운영 설정 | 한도 검증 설정 |
|---|---:|---:|
| RATE_LIMIT_IP_MAX | 300 | 5 |
| RATE_LIMIT_IP_WINDOW_SECONDS | 60 | 10 |
| RATE_LIMIT_USER_MAX | 120 | 3 |
| RATE_LIMIT_USER_WINDOW_SECONDS | 60 | 10 |
| PROJECT_STORAGE_LIMIT_BYTES | 2147483648 | 1048576 |

수치는 사용자가 대화에서 직접 지정했다. `.env.example`과 로컬 `.env`의 비밀이 아닌 다섯 항목만 추가했다. 기존 DB URL·인증 비밀·비밀번호는 변경하지 않았다. 설정 누락·0·음수·소수·범위 초과는 시작을 거부하며 입력값을 오류에 출력하지 않는다. 의존성·버전·lock 파일 변경은 없다.

일반 회귀 검사는 한도 자체를 시험하지 않으므로 IP/사용자 100000회와 프로젝트 2 GiB를 별도의 테스트 환경으로 사용한다. 기존 파일 한도 검사에 30 MiB의 가상 메타데이터가 있어 1 MiB 정책을 같은 프로젝트에 적용하면 무관한 후속 검사가 차단된다. 신규 운영 통합 검사는 프로젝트 1 MiB로 고정하고, IP 검사는 5회/10초, 사용자 검사는 3회/10초를 명시한다. 사용자 한도를 개별 검증할 때는 IP 한도를 높여 두 제한을 구분한다. 이 값들이 운영 설정으로 역주입되지 않는다.

IP는 소켓의 실제 접속 주소를 사용하고 `/api` 전체를 CORS·JSON/파일 본문 파싱 전에 제한한다. 비인증·health·OPTIONS·오류도 집계한다. 인증 이후에는 서버가 확인한 프로젝트 ID와 사용자 ID로 추가 집계한다. 피드백 ID의 실제 프로젝트를 우선하며 전달 헤더/쿼리로 바꿀 수 없다. 프로젝트가 없는 전체 목록·알림·계정 요청은 해당 세션 사용자가 속한 모든 프로젝트에 집계해 전체 목록을 통한 우회를 막는다. 소속이 없는 계정도 별도 집계한다. 로그인은 신원 확정 전에 IP 및 기존 20회/15분 정책을 유지한다. 초과 응답은 429·Retry-After·no-store다.

저장량은 공개/내부 파일의 정규화된 실제 바이트, DOM JSON·서버 생성 HTML, 피드백 `content`·댓글 `content`의 UTF-8 바이트 합계다. 재요청으로 생기는 댓글도 포함한다. DB 인덱스·임시 ZIP·제목/환경 메타데이터·별도 증빙 설명은 포함하지 않는다. 프로젝트의 트랜잭션 advisory lock 아래에서 실제 DB 사용량을 합산하므로 별도 저장량 카운터나 관리 권한이 필요하지 않다. 새 파일·본문·피드백 생성의 경쟁도 같은 잠금을 사용한다. 기존 파일 10개/30 MiB 및 단일 파일 한도는 유지한다.

초과 시 413 PROJECT_STORAGE_LIMIT과 함께 신규 작업을 롤백한다. DOM 저장 후 HTML 한도가 초과되면 해당 요청의 새 파일과 메타데이터만 정리한다. 기존 자료와 커밋 결과가 불확실한 파일은 보존한다. 기존 사용량이 이미 높아도 조회·다운로드·동일 파일/댓글 키의 재시도는 유지한다.

댓글의 `client_submission_id`는 작성자·피드백별 UUID다. 기존 SQL 001~003을 수정하지 않고 SQL 004에서 nullable 열과 유일 인덱스를 추가했다. 최초 201, 같은 내용/공개 범위/멘션 집합의 재시도 200, 같은 키에 다른 내용 409다. 피드백 행 잠금과 DB 유일성으로 동시 요청도 하나의 댓글·멘션·수신자별 알림으로 수렴한다. 기존 객체 접근 검사는 먼저 수행한다. Admin/Widget은 응답 유실 시 키와 초안을 메모리에 유지한다. [이슈 001](../issues/001-comment-idempotency.md)을 해결로 전환했다.

## 실제 검증

검증 대상은 기존 격리 복원 DB `feedback_restore_d939ff766965_2`다. 실제 `feedback_hub_app` 계정과 서로 다른 두 PG pool/서버 연결을 사용했다. 자료 준비만 관리 접속을 사용했다. 원본 업무 DB를 동시 요청 테스트 자료로 사용하지 않았다.

| 명령/검사 | 종료 코드 | 결과 |
|---|---:|---|
| Node SHA-256 및 `node .local/boiler-ops-archive/verify-browser.mjs --node-only` | 0 | 기존 Node/의존성 리소스 6392개 일치. 사용하지 않는 DockSlate 3개는 실행하지 않음 |
| `node .local/operational-prepare.mjs` | 0 | 승인 설정·기존 복원 DB의 새 마이그레이션·임시 런타임 권한 준비 |
| `npm run db:migrate` | 0 | 관리 접속으로 로컬 원본에 004 적용. 기존 댓글 및 적용 SQL 유지 |
| `npm run build` | 0 | 언어/주석 lint·contracts·Widget·API·Admin 타입/빌드 |
| `npm run test:operational` | 0 | 13 tests, 13 pass, 0 fail. [최초 전체 성공 로그](18-test-operational.log) |
| `node .local/operational-recheck.mjs` | 0 | DB 재시작 후 최종 코드로 13 tests/13 pass 재확인. [최종 로그](18-test-operational-final.log) |
| `node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts tests/snapshot.test.ts tests/zip.test.ts` | 0 | 기존 API·인증·댓글·알림·상태·스냅샷·ZIP 36 tests/36 pass. [최종 로그](18-api-regression-final.log) |
| `node --import tsx --test --test-skip-pattern "\uBE0C\uB77C\uC6B0\uC800" tests/feedback.test.ts` | 0 | 피드백 API 4개 하위 검사와 상위 1개 통과. 기존 직접 Chrome 브라우저 검사는 명시적으로 제외. [최종 로그](18-feedback-api-final.log) |
| `npm run test:environment` | 0 | 7 tests/7 pass |
| `npm run test:comment-policy` | 0 | 5 tests/5 pass |
| `npm run test:client-env` / `test:client-secrets` | 각각 0 | 1개/2개 통과. 실제 비밀값을 로그에 출력하지 않음 |
| `npm run check:client-secrets` | 0 | 현재 Hub/Widget 산출물 5개에서 DB/관리 URL·비밀번호·인증 비밀 일치 없음 |
| `npm run db:check` | 0 | 실제 실행 역할의 관리자 속성·소유권·특권 상속 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사. 기능 검사로 해석하지 않음 |
| `tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop` 및 변경 테스트/fixture 파일 | 0 | 테스트·기존 권한 검사 호출부 타입 검사 |
| `node --import tsx --test tests/rate-limit.test.ts` | 0 | 설정 오류·시간창 만료·1024개 활성 키 보존·초과 집계 차단 2 tests/2 pass |
| Playwright MCP의 실제 Admin·Widget | 해당 없음 | 저장 응답을 DB 커밋 뒤 중단하고 재등록. 두 UI 모두 동일 UUID·201→200·댓글 1개. 제품 API·제한 DB 계정을 사용 |
| `node .local/operational-startup.mjs` | 0 | 컴파일된 실제 엔트리포인트로 원본 DB health 200, 실제 제한 계정 연결 확인 후 해당 임시 서버만 종료 |
| `node .local/operational-final.mjs` | 0 | 원본 데이터 수·SQL 001~003 해시 유지, 기존 검증 첨부 3개 크기/해시 일치, 복원 DB 임시 권한 회수 및 원본 앱 접근 유지 |

[명령 종료 기록](18-command-results.json), [DB 재시작 후 최종 명령](18-final-commands.json), [운영 API 검증 상세](18-operational-api.json), [브라우저 결과](18-browser-result.json), [브라우저 DB 결과](18-browser-database.json), [최종 보존 확인](18-final-validation.json)에 근거를 기록했다. 테스트 개수에는 상위 테스트도 포함된다. 별도 단위 재실행을 더해 서로 다른 기능 검증 개수를 늘리지 않았다.

신규 통합 검사는 다음을 실제 확인했다.

- IP 위조 헤더·경로 대소문자·다른 메서드·OPTIONS·큰 본문으로 요청 제한 우회 불가.
- 같은 프로젝트·사용자의 세션/JWT 교체는 집계를 유지. 서로 다른 프로젝트/사용자는 별도 집계. 전체 목록으로 한도를 우회하지 못함.
- 댓글 응답을 실제 커밋 후 소켓에서 파기하고 재시도해 200·기존 ID 반환. 같은 키의 본문/내부 공개 범위/멘션 변경은 409.
- 서로 다른 두 API 서버의 동시 댓글 12건이 201 한 번·200 열한 번과 댓글/멘션/알림 각각 한 개로 수렴.
- 알림 INSERT 직전에 테스트 장애를 주입한 실제 DB 트랜잭션에서 댓글·키·멘션·알림 모두 롤백. 같은 키의 이후 재시도는 정상 생성. 이 항목만 알림 전송 직전 테스트 예외를 주입했고 DB를 가짜로 대체하지 않음.
- 한글 2글자=6 UTF-8 바이트의 정확한 1 MiB 경계, 내부 댓글 포함, 다른 프로젝트의 정상 쓰기, 실패한 피드백/재요청의 상태·버전 롤백.
- 다른 피드백의 동시 업로드와 파일 대 피드백/댓글 쓰기에서 하나만 저장. 동시 초과 불가.
- DOM·생성 HTML 합산 및 HTML 실패 시 새 DOM 파일/메타데이터 정리. 기존 첨부 재전송·다운로드 SHA-256 유지.
- 비인증 401·CSRF 403·잘못된 멘션 400·다른 프로젝트 404·로그아웃 세션 재사용 401 유지.

## 변경 파일

- `apps/api/src/config.ts`, `app.ts`, `rate-limit.ts`, `user-rate-limit.ts`: 필수 환경 설정, IP/프로젝트·사용자 미들웨어와 적용 순서.
- `apps/api/src/storage-quota.ts`, `feedback.ts`, `files.ts`, `comments.ts`, `workflow.ts`: 모든 해당 본문/파일 쓰기의 공통 프로젝트 한도.
- `apps/api/sql/004_comment_submission.sql`, `apps/api/src/comments.ts`: 기존 댓글 보존·재시도 ID·충돌/동시 요청 제어.
- `apps/admin/src/Discussion.tsx`, `packages/widget/src/index.ts`: 같은 초안의 재시도 키 유지·한도 오류 안내.
- `tests/operational.test.ts`, `rate-limit.test.ts`, `helpers/operational-env.ts`: 실제 제한 계정의 다중 연결·실패/경계/우회 테스트와 테스트 전용 정책.
- `tests/helpers/isolated-api.ts`, `auth.test.ts`, `database-permissions.test.ts`: 기존 테스트의 명시적 회귀용 환경 주입.
- `.env.example`, 로컬 `.env`, `package.json`, `scripts/test-all.mjs`: 승인된 설정과 검증 명령 연결. 새 패키지 없음.
- `.project/plan.md`, `README.md`, API/Widget 계약·저장 아키텍처·이슈 001·결과 01/13/18: 현재 정책과 실제 상태 반영.

기존 파일·댓글·첨부·DB·컨테이너·볼륨 삭제 없음. 롤백이 확인된 실패 요청의 신규 임시 파일만 정리했다. 테스트 자료·이전 백업·복원 DB는 보존했다. 원본 DB의 피드백/댓글/첨부는 작업 전후 모두 0건이므로 운영 데이터가 있는 DB에 대한 보존 검증으로 확대하지 않는다. 별도의 기존 검증 자료에서는 첨부 3개의 실제 보존을 확인했다.

## 실패 기록과 해결

1. 최초 혼합 쓰기 테스트가 PNG와 같은 길이인 142291자의 본문을 보내 개별 본문 한도에서 400이 발생했다. 유효한 짧은 본문으로 고치고 실제 성공한 쪽의 바이트를 기준으로 합산을 확인해 통과했다. [원본 실패](18-operational-first.log)를 보존했다.
2. 테스트의 헤더 타입이 쿠키/CSRF 두 필드로 좁게 추론돼 타입 종료 2가 발생했다. 명시적인 문자열 헤더 맵으로 수정 후 종료 0. [최초 타입 로그](18-types-first.log).
3. PowerShell의 UTF-8 스크립트 해석으로 한글 테스트 제외 패턴이 손상돼 정규식 오류 종료 1이 발생했다. ASCII 유니코드 이스케이프로 재실행해 종료 0. [실패 로그](18-feedback-command-first.log)와 [최초 명령 결과](18-command-results-first.json)를 보존했다. 최초 명령 JSON의 깨진 문자도 최종 언어 lint에서 실패했으므로 JSON 값의 동일성을 확인한 뒤 유니코드 이스케이프로 기록했다. 제품 화면의 한글 오류가 아니다.
4. 마지막 회귀 재실행에서 DB가 중지돼 ECONNREFUSED·종료 1이 발생했다. 사용자가 기존 PostgreSQL 컨테이너를 시작한 후 신규 13개·기존 36개·피드백 API 5개를 최종 재실행했다. [연결 실패](18-api-regression-db-unavailable.log)를 남겼다. 컨테이너 삭제/재생성은 하지 않았다.
5. `npm test`는 기존 DockSlate docker.exe 해시 불일치로 종료 1이다. [전체 명령 로그](18-full-test.log). Docker CLI를 실행하거나 기준 해시를 덮어쓰지 않았다.
6. 직접 설치된 Chrome 리소스 검사는 고정된 `157.0.8103.79/chrome.dll.sig` 파일 부재로 종료 1이다. [사전 검사](18-browser-resource-preflight.log). 해당 Chrome 실행을 중단하고, 변경 UI는 관리형 Playwright MCP 브라우저로 별도 검증했다. 기존 전체 E2E 재통과라고 보고하지 않는다.

## 남은 위험과 후속 경계

- 요청량은 단일 API 프로세스의 고정 시간창이며 재시작하면 초기화된다. 시간창 경계의 연속 버스트와 여러 프로세스 합산은 추가로 제한하지 않는다. 현재 로컬 단일 프로세스 구조를 유지했으며 Redis/프록시 설정을 추가하지 않았다. 프록시 뒤에서는 실제 접속 IP가 프록시 하나로 집계될 수 있다.
- 1024개 활성 IP/사용자 키가 차면 새 키를 429로 거부한다. 메모리를 제한하고 우회는 막지만 실제 사용자 수·정상 부하에서 적합한지는 부하 테스트가 필요하다.
- 프로젝트 한도는 논리적 파일/본문 사용량이다. 물리 디스크 여유, 백업·고아 파일·DB 인덱스·별도 증빙 설명 등 전체 서버 저장량을 제한하지 않는다. 사용량 합산 쿼리는 기존 프로젝트/피드백 인덱스를 사용하지만 대용량 성능/SLO는 측정하지 않았다.
- `client_submission_id`가 없는 구버전 외부 호출은 중복 방지가 적용되지 않는다. 새 Widget 빌드는 항상 키를 전송하지만 이번 작업에서는 BoilerOps 원본·전달물을 갱신하지 않았다. 키는 메모리만 사용하므로 페이지 재로드/위젯 파괴 후에는 기존 대화를 먼저 확인해야 한다.
- 기존 전체 Chrome E2E, 전체 npm test, 실제 운영의 다중 프로세스/디스크 부하 검증은 통과로 표시하지 않는다. 새로운 API 및 변경된 두 UI의 실제 검증 범위와 구분한다.
- 정기/외부 백업, 실제 운영 배포·롤백·라우팅, Git Push, BoilerOps 원본 반영은 이번 작업에서 수행하지 않았다. 운영 관련 후속 작업으로 유지한다.

## 재검증 절차

원본 업무 DB에 테스트 자료를 만들지 않는다. `OPERATIONAL_TEST_DATABASE`에는 기존 격리 복원 DB 이름을 명시하고, [DB 권한 문서](../security/database-runtime-role.md)의 GRANT 부분만 해당 DB에서 준비한다. 역할 생성이나 데이터 삭제는 하지 않는다. 복원 DB에도 SQL 004가 적용돼 있어야 한다.

```powershell
$env:OPERATIONAL_TEST_DATABASE = 'feedback_restore_d939ff766965_2'
npm run test:operational
```

현재 검증은 종료했으며 해당 복원 DB의 임시 앱 권한은 회수했다. 그대로 명령만 실행하면 권한 오류가 나는 것이 정상이다. 필요한 권한을 준비한 후 검사하고 완료 시 복원 DB에 부여한 권한만 회수한다. 실제 자격 증명을 명령행·문서에 넣지 않는다. 일반 회귀 검사의 자료는 기존처럼 관리 접속 트랜잭션에서 롤백한다.

이번 작업은 외부 다운로드가 없다. 기존 Node/의존성과 테스트 PNG는 저장된 SHA-256을 사용 직전에 비교했다. PNG의 기존 출처·해시·크기는 [15번 도구/자료 기록](15-pg-client-hashes.json)에 있고, 해시 기준을 갱신하지 않았다.
