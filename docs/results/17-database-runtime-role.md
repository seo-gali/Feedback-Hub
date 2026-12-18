# 로컬 DB 과다 권한 해소 — 2026-11-25

로컬 Hub API의 superuser 접속 문제를 해결했다. 사용자의 DB 권한 분리 진행 지시에 따라 복원 DB에서 먼저 검증한 뒤 원본 Hub의 접속 역할과 로컬 환경 설정을 전환했다. API의 실제 실행 계정은 feedback_hub_app이며 관리 접속은 MAINTENANCE_DATABASE_URL로 분리했다. 사용자 로그인 방식·테이블/SQL 마이그레이션·기술 스택·의존성/lock·컨테이너/볼륨은 변경하지 않았다.

## 변경과 적용 범위

- feedback_hub_runtime은 NOLOGIN 권한 묶음이고 feedback_hub_app은 로그인 역할이다. 둘 다 관리자 속성이 없고 앱은 명시한 테이블 권한만 상속한다. 기존 관리 계정의 비밀번호/권한을 바꾸거나 삭제하지 않았다.
- apps/api/src/db.ts의 assertRuntimeDatabaseRole을 실제 서버 시작과 db:check에서 공유한다. 소유권·특권 역할 상속도 함께 검사하며 실패 시 서버를 열지 않는다.
- API는 DATABASE_URL만 접속에 사용한다. migrate.ts/bootstrap.ts 및 기존 트랜잭션 테스트의 자료 준비는 readMaintenanceDatabaseUrl을 사용한다. 관리 설정이 없으면 명시적으로 실패한다.
- 관리 URL과 해석한 비밀번호를 서버 자료 마스킹·가짜 환경 빌드 검사·실제 클라이언트 비밀 검사에 추가했다. 실제 값은 문서·명령 인수·출력에 넣지 않았다.
- README·.env.example·setup 안내를 권한 분리 조건에 맞췄다. 신규 설정은 runtime 비밀번호 자리표시자를 실제 로컬 값으로 교체하고 DB 역할을 준비해야 한다. 현재 로컬 전환은 완료했다.

실제 원본 업무 데이터 변경이나 삭제는 없었다. 두 역할 생성과 필요한 DB/스키마/테이블 GRANT만 적용했다. 환경 변경 전 비밀 파일과 전환용 자격 증명은 Git 제외 .local/db-permission-transition 안에 비공개로 보존한다. 이 파일들은 공개 전달물에 포함하지 않는다.

## 실제 검증 결과

먼저 feedback_restore_d939ff766965_2에 역할 권한을 준비했다. tests/database-permissions.test.ts는 실제 비밀번호 인증으로 접속한 런타임 pool과 별도 관리 pool을 사용했다. 역할을 흉내 낸 DB나 모의 응답을 사용하지 않았다. 관리 pool은 격리된 테스트 사용자·프로젝트 준비에만 사용했다.

| 검사 | 실제 결과 |
|---|---|
| 제한 계정 속성 | superuser·CREATEDB·CREATEROLE·REPLICATION·BYPASSRLS·public CREATE·DB CREATE·DB/테이블 소유권·특권 상속 전부 false |
| 비밀번호 인증 | 생성한 별도 비밀번호로 실제 접속 성공. 잘못된 비밀번호는 28P01 |
| SQL 차단 | public 테이블 생성·역할 생성·관리 역할 전환·자기 superuser 승격·마이그레이션 테이블 조회·프로젝트 설정 INSERT·자격 증명 UPDATE·DELETE 실행 계획 모두 42501 |
| 데이터 파괴 방지 | DELETE는 EXPLAIN으로 권한만 검사했고 TRUNCATE는 실제 실행하지 않았다. DELETE/TRUNCATE 권한 false. 새 객체 시험은 트랜잭션에서만 수행하고 롤백 |
| 실제 런타임 API | 로그인·JWT 신원 생성·접수·다른 사용자 차단·일반 구성원 변경 차단·댓글·멘션·알림 읽음 처리 통과 |
| 파일/업무 흐름 | 이미지 업로드/다운로드 SHA-256·정적 스냅샷·수정 증빙·ZIP 해시·상태 전환·재요청·로그아웃 뒤 세션 401 통과 |
| 실제 브라우저 | 관리 화면 로그인 200→me 200→로그아웃 200→이전 세션 재사용 401. 테스트 전용 사용자만 사용 |
| 실제 원본 서버 시작 | 빌드한 apps/api/dist/index.js로 health 200. 원본 feedback_hub의 pg_stat_activity에서 실제 API 연결 역할 확인 |
| 관리자 접속 주입 | 같은 실행 파일에 관리 접속을 주입하면 자식 프로세스 종료 1, 포트 미개방. 검사 도구는 예상한 거부를 확인해 종료 0 |
| 클라이언트 비밀값 | Hub/Widget/BoilerOps 빌드 17개 파일에서 현재 API/관리 접속·비밀번호·기존 서버 비밀과 인코딩 변형 일치 0개 |

복원 DB에는 테스트 자료만 추가했고 삭제하지 않았다. 최초 실패 시도와 성공 시도의 테스트 사용자/프로젝트 및 별도 이미지 경로를 보존했다. 브라우저/임시 API를 종료한 뒤 복원 DB의 앱용 테이블/스키마/명시적 접속 권한을 회수했다. 회수 뒤 복원 DB 자격 증명 테이블 조회는 42501이고 원본 Hub 조회는 정상인 것을 실제 확인했다. [회수 결과](17-test-access-revoked.json)를 보존했다.

## 명령과 종료 상태

실행 전 Node와 필요한 기존 의존성의 고정 해시 6,392개를 재검증했다. 외부 다운로드·패키지 설치·버전/lock 변경은 없다.

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| node .local/db-permission-transition.mjs prepare | 0 | 복원 DB 권한 준비·새 앱 비밀번호의 실제 접속. [결과](17-role-prepare.json) |
| node .local/run-db-permissions.mjs | 최초 1, 수정 후 0 | 실제 tsx --test tests/database-permissions.test.ts, 5 tests/5 pass/0 skipped. [로그](17-database-permissions.log), [결과](17-database-permissions.json) |
| node .local/db-permission-transition.mjs apply | 0 | 검증 후 원본 권한·DATABASE_URL 전환, 관리 접속 보존. [결과](17-role-transition.json) |
| npm run build | 0 | 신규 주석 0/기존 13, 표기 검사 및 contracts/Widget/API/Admin 빌드 |
| npm run test:environment | 0 | 7 tests/7 pass. API/관리 설정 분리 및 잘못된 설정 거부 |
| npm run test:comment-policy | 0 | 5 tests/5 pass |
| npm run test:client-env / test:client-secrets | 각각 0 | 1개/2개 테스트 통과, 관리 환경 검사값과 인코딩 변형 포함 |
| npm run db:migrate | 0 | 관리 접속으로 기존 마이그레이션 확인. 새 SQL 적용/기존 SQL 수정 없음 |
| npm run db:check | 0 | 원본 실제 런타임 권한 검사 통과 |
| npm run check:client-secrets | 0 | Hub/Widget 산출물 5개에서 비밀값 일치 없음 |
| node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts | 0 | 기존 인증/프로젝트·댓글·알림·워크플로 31 tests/31 pass. 자료 준비용 관리 트랜잭션과 롤백 사용. 위의 실제 제한 pool 검사와 범위를 구분 |
| tsc --noEmit --strict ... 관리 CLI·변경한 테스트 | 0 | 마이그레이션/부트스트랩/db:check/신규 권한 테스트/기존 fixture 타입 확인 |
| npm run verify | 0 | 필수 파일 27개 구조 검사 |
| Playwright MCP 실제 브라우저 | 프로세스 종료 코드 없음 | UI/API 결과 200/200/200/401. [결과](17-browser-result.json) |
| node .local/check-runtime-startup.mjs | 0 | 실제 빌드 서버와 원본 DB 연결 역할 확인. [결과](17-runtime-startup.json) |
| node .local/check-startup-rejection.mjs | 0 | 관리자 자격 주입 거부. [결과](17-startup-rejection.json) |
| node .local/boiler-ops-archive/check-release.mjs --db-transition | 0 | DB 최소 권한 및 세 빌드 경로 17개 비밀값 검사. [결과](17-security.json) |
| node .local/revoke-db-test-access.mjs | 0 | 임시 복원 DB 권한 회수, 원본 접근 유지, 삭제 없음 |

[명령별 종료 상태](17-command-results.json)와 17-*.log에 원시 실행 결과를 보존했다. private 검사 도구는 현재 승인한 로컬 작업용이며 신규 환경의 무인 설치 도구로 검증했다고 주장하지 않는다. 반복 운영 절차는 [계정 안내](../security/database-runtime-role.md)를 따른다.

최종 npm run lint와 npm run db:check도 각각 종료 0이었다. [최종 확인](17-final-validation.json)에 적용 SQL 001~003의 기존 SHA-256 불변과 변경 문서의 상대 링크 검사를 함께 기록했다. 코드/데이터 파일 삭제, 기존 마이그레이션 변경, 신규 의존성/lock 갱신은 없다.

## 최초 검사 오류와 수정

첫 권한 테스트는 종료 1이었다. 테스트 도구가 connectionString에 있는 비밀번호를 별도 pool.password로 교체하려 해 실제로 틀린 비밀번호를 보내지 못했고, 피드백 자료에서 필수 context를 누락했다. 두 입력을 수정했다. 하위 테스트 실패가 있어도 보고서에 성공을 쓸 수 있던 도구 오류도 모든 단계 통과 조건으로 수정했다. [첫 실행 로그](17-first-permission-attempt.log)와 [실패 판정 정정](17-first-permission-attempt.json)을 보존했고 종료 0을 확인하기 전 원본에 전환하지 않았다.

브라우저 첫 검사는 쿠키 조회에 /api/v1 경로를 포함하지 않아 중단됐다. 조회 경로를 수정해 전체 로그인/로그아웃/재사용 차단을 실제 통과했다. [초기 시도](17-browser-attempt.json)를 보존한다. 실제 운영 비밀번호/토큰을 브라우저 도구에 전송하지 않았다.

## 현재 남은 범위

로컬 DB의 관리자 계정 사용 문제는 해결했다. 기존 관리 계정은 명시적인 마이그레이션·부트스트랩 작업을 위해 유지한다. 현재 API가 해당 접속을 사용하지 않으며 주입해 시작해도 거부된다. 원래 PUBLIC 기본 권한과 사용자 인증/프로젝트 격리 방식은 유지했다.

정기/외부 백업·운영 배포 버전 교체는 이번 DB 권한 작업의 적용 대상이 아니다. 기존 로컬 백업/첨부 복원 성공 기록은 유지한다. DockSlate와 Chrome의 기존 리소스 검사 문제를 우회하거나 전체 npm test가 통과했다고 표시하지 않았다. 이번 실제 브라우저 검사는 관리되는 Playwright 도구로 수행했다.
