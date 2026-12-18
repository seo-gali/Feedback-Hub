# 주석 분류·정리 — 2026-11-24

Feedback Hub의 직접 작성 코드·설정에서 24개 주석/24줄을 확인했다. Tautology 11개, Stale 1개, Excuse 1개, Decision Record 11개다. 수정 가능한 11줄을 제거했고 적용된 SQL 마이그레이션의 13줄은 원본 보존 규칙 때문에 남겼다. 의존성·생성 빌드·.local의 별도 BoilerOps 후보는 이 작업의 코드 범위에 포함하지 않는다.

## 개별 분류와 조치

위치는 정리 전 기준이다. [원본 목록](16-comments-before.json)의 각 토큰은 내용/위치/SHA-256으로 식별한다.

| 파일·원래 행 | 분류 | 조치·근거 |
|---|---|---|
| .env.example:11 | Decision Record | 삭제, [ADR 0001](../decisions/0001-credentials-and-runtime-roles.md). 두 서버에만 공유하는 비밀의 경계 |
| .env.example:13 | Stale | 삭제. 이미 구현된 부트스트랩을 구현 후 작업으로 설명 |
| apps/api/src/comments.ts:44 | Excuse | 삭제, [이슈 001](../issues/001-comment-idempotency.md). 응답 유실 뒤 댓글 중복 위험을 추적하며 해결 완료로 표시하지 않음 |
| tests/auth.test.ts:27 | Decision Record | 삭제, [ADR 0002](../decisions/0002-transactional-test-isolation.md). 제품 트랜잭션을 savepoint로 대응하는 테스트 격리 선택 |
| scripts/setup.ps1:1 | Tautology | 삭제. setup 파일의 역할을 반복 |
| scripts/setup.ps1:8 | Tautology | 삭제. 바로 다음 Docker 조회 명령을 반복 |
| scripts/setup.ps1:15 | Tautology | 삭제. 바로 다음 npm install을 반복 |
| docs/security/database-role-review.sql:1 | Decision Record | 삭제, ADR 0001. 미적용 검토안의 상태를 코드 밖에서 유지 |
| docs/security/database-role-review.sql:2 | Decision Record | 삭제, ADR 0001. 승인·백업/복원·격리 검증의 적용 조건 |
| docs/security/database-role-review.sql:28 | Decision Record | 삭제, ADR 0001. 비밀번호/접속 설정을 SQL 밖에서 처리하는 선택 |
| docs/security/database-role-review.sql:29 | Decision Record | 삭제, ADR 0001. 런타임과 마이그레이션/부트스트랩 권한 분리 검토 |
| apps/api/sql/001_init.sql:1 | Tautology | 원본 보존으로 보류. 초기 스키마 파일명/DDL을 반복 |
| apps/api/sql/001_init.sql:89 | Tautology | 원본 보존으로 보류. 바로 다음 UNIQUE 인덱스와 같은 설명 |
| apps/api/sql/002_feedback_workflow.sql:1 | Tautology | 원본 보존으로 보류. 파일의 데이터 확장 내용을 반복 |
| apps/api/sql/002_feedback_workflow.sql:14 | Tautology | 원본 보존으로 보류. 다음 첨부 테이블을 설명 |
| apps/api/sql/002_feedback_workflow.sql:31 | Decision Record | [ADR 0003](../decisions/0003-manual-evidence-scope.md)로 활성 설명 이관. 적용 SQL 원문만 보존 |
| apps/api/sql/003_architecture.sql:1 | Tautology | 원본 보존으로 보류. 다음 외부 신원 테이블을 설명 |
| apps/api/sql/003_architecture.sql:11 | Decision Record | ADR 0001로 활성 설명 이관. 서명 비밀값의 DB 저장 금지. 적용 SQL 원문 보존 |
| apps/api/sql/003_architecture.sql:25 | Decision Record | ADR 0001로 활성 설명 이관. SQL의 문자열 컬럼만으로 알 수 없는 Argon2id 선택. 적용 SQL 원문 보존 |
| apps/api/sql/003_architecture.sql:34 | Decision Record | ADR 0001로 활성 설명 이관. HttpOnly/토큰 해시의 인증 경계. 적용 SQL 원문 보존 |
| apps/api/sql/003_architecture.sql:45 | Decision Record | [ADR 0004](../decisions/0004-feedback-concurrency.md)로 활성 설명 이관. 버전/접수 멱등키의 동시성 선택. 적용 SQL 원문 보존 |
| apps/api/sql/003_architecture.sql:50 | Tautology | 원본 보존으로 보류. 다음 복합 외래키의 프로젝트 구성원 제한을 반복 |
| apps/api/sql/003_architecture.sql:55 | Tautology | 원본 보존으로 보류. 다음 스냅샷 컬럼을 설명 |
| apps/api/sql/003_architecture.sql:61 | Tautology | 원본 보존으로 보류. 다음 CREATE INDEX를 반복 |

원격 Git 저장소가 연결되지 않아 GitHub 이슈/PR을 만들지 않았다. 이슈 001은 저장소 안에서 추적한다. 기존 마이그레이션 수정 금지와 현재 요청의 ratchet 접근을 함께 적용해 13개 잔여 주석을 명시적으로 동결했다. 보류 항목을 삭제 완료로 계산하지 않는다.

## 신규 주석 금지와 기준선

scripts/check-comments.mjs가 TypeScript AST, CSS 파서, PowerShell 파서와 SQL/설정/HTML 토큰 구분을 사용한다. URL·정규식·문자열·JSX 텍스트는 주석으로 계산하지 않는다. 초기 개발 중 JSX 텍스트 오탐과 PowerShell UTF-8 BOM 위치 차이를 실제 검사로 발견해 수정했고 관련 테스트를 포함했다.

scripts/comment-policy.json이 검사 범위를 정한다. scripts/comment-baseline.json은 기존 마이그레이션의 파일/내용 해시/개수 13개만 허용한다. 새 내용·다른 파일·같은 내용의 개수 증가는 실패한다. 삭제 후에는 npm run comments:prune으로 기준선을 줄이며 이 명령은 신규 주석을 허용하지 않는다. 줄바꿈 차이는 해시에서 정규화한다.

npm run lint:comments를 추가했고 npm run lint 및 전체 build에 연결했다. test:comment-policy는 전체 test 러너에도 연결했으며, 전체 test가 기존 외부 리소스 검사에서 중단되는 문제는 별도로 유지한다. 기준선을 늘려 그 문제나 주석 위반을 숨기지 않았다.

저장소 스킬은 [skills/delete-comment/SKILL.md](../../skills/delete-comment/SKILL.md)다. AGENTS.md에서 /delete-comment 요청을 이 파일로 연결했다. 읽기 전용 .agents/.codex나 전역 스킬 설정은 수정하지 않았다. 네이티브 메뉴 등록 여부를 검증했다고 주장하지 않는다.

## 실제 검증과 줄 수

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| npm run test:comment-policy | 0 | 5 tests/5 pass. 문자열/정규식/JSX·HTML/CSS·SQL/설정·PowerShell BOM·기준선 증가/변경/삭제 검사 |
| npm run test:environment | 0 | 6 tests/6 pass. PowerShell setup 변경 회귀 포함 |
| npm run build | 0 | lint(표기·주석)와 contracts/Widget/API/Admin 타입·빌드 |
| npm run verify | 0 | 필수 파일 27개 구조 검사 |
| 공식 skill-creator/scripts/quick_validate.py skills/delete-comment | 0 | Skill is valid! 실행 전 도구 SHA-256 6068513D924ED3559E186DFCDEAD7439129828DCF402167FD925C06DFFBF2806 확인 |

[실제 명령 종료 상태](16-command-results.json), [정리 후 목록](16-comments-after.json), 16-*.log에 근거를 남겼다. 기존 SQL 세 파일의 SHA-256은 정리 전후 동일했다: 001 DEBEEA44C88CAA316604BEA6527460B8FF6C13D76D8690D7AC44EA6629BFC796, 002 DA0DD491FFAFB09294CD2995B30D59F6C0705773AC0DB53017FADEE09EADF38C, 003 468FDEA132B65E2D5F7695DD2D52DCFA448D5EDB62BB84B5A04AB4BDCBBD4F2B.

정리 전 주석은 모두 전용 한 줄이어서 전체 삭제 시 코드/설정 24줄 감소로 추정된다. 이번에는 11줄을 삭제했고 13줄이 남았다. 새 린트·테스트·ADR·스킬 추가를 포함하면 저장소 전체 줄 수는 증가하므로 24줄을 전체 변경의 순감소라고 보고하지 않는다.

실제 제품 코드 동작·인증/DB·의존성 버전·lock은 변경하지 않았다. 삭제는 주석 11줄이며 파일/기존 데이터 삭제는 없다. Chrome 구성 파일의 기존 해시 목록 중 사라진 항목이 발견돼 브라우저 리소스 검사는 실패 상태를 보존했고, 이번 브라우저를 사용하지 않는 린트/빌드는 필요한 Node 리소스만 검사해 실행했다. 별도 [실제 Kafka·AI·백업 복원](15-kafka-ai-backup.md)은 통과했다.

최종 문서 정리 시 npm run lint도 종료 0이었다. [추가 확인](16-final-validation.json)에 신규 주석 0개·기존 13개 및 적용 SQL 세 파일의 원본 해시 불변을 기록했다. README와 AGENTS.md에 명령/스킬 사용 경로를 연결했다.
