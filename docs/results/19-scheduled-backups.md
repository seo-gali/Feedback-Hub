# 정기·외부 백업 준비 및 로컬 검증 — 2026-11-26

DB·첨부의 자동 실행용 백업 절차, 무결성 검사, 덮어쓰기 없는 격리 복원, 실패 감지를 구현했다. **현재 로컬 개발·웹 서비스 연동 단계의 백업 작업은 로컬 검증 완료로 종료한다.** 사용자의 2026-11-26 지시에 따라 외부 백업·자동 예약·30일 보존에 따른 삭제는 실제 운영 배포 준비 단계로 보류한다. 외부 경로를 추가로 요청하지 않는다. 운영 배포·Git Push·BoilerOps 원본 반영·기존 데이터 삭제는 수행하지 않았다.

## 현재 단계 종료 상태

- 로컬 백업·무결성·격리 복원 성공 및 실패 감지 증거는 그대로 유지한다. 새 백업이나 추가 복원 DB를 만들지 않는다.
- BACKUP_EXTERNAL_DIR는 공백, BACKUP_SCHEDULE_ENABLED는 false를 유지한다. 예약 등록·자동 삭제는 비활성이다.
- 기존 DB·첨부·백업·복원 검증 자료를 보존한다. 외부 경로 요청과 보존 정책 구현을 현재 작업에서 중단한다.
- 외부 복사/독립 복원·예약·보존 정책은 운영 배포 준비 시 별도로 검토한다. 현재 기능/BoilerOps 로컬 연동 검증의 차단 조건으로 취급하지 않는다.

## 정책과 구현

사용자가 직접 지정한 정책은 매일 1회, 03:00, Asia/Seoul, 30일 보존이다. `.env.example`과 로컬 `.env`의 BACKUP_FREQUENCY·BACKUP_TIME·BACKUP_TIME_ZONE·BACKUP_RETENTION_DAYS로 관리한다. BACKUP_EXTERNAL_DIR는 공백, BACKUP_SCHEDULE_ENABLED는 false다. 기존 백업 삭제 금지에 따라 30일을 지나도 자동 삭제하지 않는다. [운영자 절차](../security/backups.md)에 명령·설정·실패 판독 방법을 기록했다.

기존 `.local/boiler-ops-archive/backup-restore.mjs`는 일회성 검증용으로, 결과 15를 고정 경로에 쓰고 복원 앱을 관리 접속으로 직접 실행했다. 기존 결과를 덮어쓰거나 현재 API 역할 분리를 깨지 않도록 그 도구는 재실행/수정하지 않았다. 기존 PostgreSQL 도구 해시 목록, 읽기 전용 스냅샷과 행/스키마 비교 방식, API의 비공개 파일 검증 함수를 재사용해 `scripts/backup.mjs`로 실행 경로를 분리했다.

- 기존 MAINTENANCE_DATABASE_URL로 REPEATABLE READ READ ONLY를 시작하고 내보낸 스냅샷을 pg_dump에도 전달한다. 같은 스냅샷의 첨부만 크기·SHA-256·경로 검사 후 복사한다.
- PNG·DOM JSON·생성 HTML을 포함한 모든 DB 참조 파일을 복사한다. 스냅샷 이후 커밋된 첨부·본문은 이번 복원 시점에서 제외한다. API의 기존 UUID 배타 생성/파일 불변 계약을 유지하며 서비스를 중지하지 않는다.
- 새 UUID의 .partial 경로에 쓰고 전체 파일·manifest 해시를 확인한 뒤 최종 이름으로 바꾼다. 정상/실패 결과 파일도 실행마다 새로 쓴다. 이전 정상 백업·상태 파일을 덮어쓰지 않는다.
- 같은 DB의 중복 백업은 세션 advisory lock으로 거부한다. 실패 시 고정 오류 코드·단계·native 종료 상태를 남기고 종료 1을 반환한다. 원시 DB 오류/native stderr나 환경 비밀값은 로그에 넣지 않는다.
- 외부 절대 폴더 경로를 지정하면 별도의 새 경로에 복사하고 복사 후 다시 해시를 검사한다. 실패하면 기존 정상 백업과 새 로컬 봉인을 보존하고 실행을 실패로 기록한다. 이번 외부 경로 코드는 같은 디스크의 격리 테스트 폴더에서만 검사했다.
- 복원은 매번 새로운 feedback_backup_restore_<uuid> DB와 .local/backup-restores/<run-id>/assets에만 수행한다. 원본 DB/경로 선택·--clean·자동 삭제·서비스 전환은 제공하지 않는다.
- 덤프는 --no-owner·--no-acl이다. 클러스터 계정·역할/ACL 복원을 성공했다고 표시하지 않는다. API 실행 계정의 기존 권한은 그대로이며 새 복원 DB에는 테이블 권한을 자동 부여하지 않는다.
- plan과 --scheduled 실행은 외부 경로의 정상 생성 기록·현재 무결성·활성화 설정을 검사한다. 조건이 없으면 예약용 실행을 차단한다. OS 스케줄러 등록 코드를 실행하지 않았다. plan의 schedulerRegistered:false는 이 도구가 등록하지 않았다는 뜻이며 OS 작업 목록 조회 결과가 아니다.

## 실제 명령과 종료 상태

| 명령/검사 | 종료 코드 | 결과 |
|---|---:|---|
| Node SHA-256 및 `node .local/boiler-ops-archive/verify-browser.mjs --node-only` | 0 | Node와 기존 의존성 6392개 무결성 일치. 미사용 DockSlate는 실행하지 않음 |
| `node .local/configure-backup.mjs` | 0 | 승인 정책 9개 환경 항목 반영. 기존 DB/인증 설정 변경 없음 |
| `npm run backup:create` | 0 | 실제 원본 DB 16개 테이블 덤프·봉인·해시 검사. 원본에 첨부는 0개 |
| `npm run backup:plan` | 0 | daily·03:00·Asia/Seoul·30일 확인. 외부 미지정·예약 비활성·자동 삭제 없음 |
| `npm run test:backup` | 0 | 3 tests/3 pass. 설정·변조/경로 이탈·명시적 기대 해시·예약 차단·실패 CLI/비밀값 비노출 |
| `$env:BACKUP_INTEGRATION_TEST='true'; npm run test:backup:integration` | 0 | 8 tests/8 pass. 실제 pg_dump/restore·동시 쓰기·PNG/DOM/HTML 정합성·실패 보존·역할 분리 |
| `node scripts/backup.mjs verify <검증 백업 경로> <기록한 manifest SHA-256>` | 0 | 실제 첨부 포함 백업의 4개 파일 검사 |
| `node scripts/backup.mjs restore <검증 백업 경로> <기록한 manifest SHA-256>` | 0 | 별도 새 DB로 16개 테이블·첨부 3개 복원/정합성 통과 |
| `node scripts/backup.mjs create`의 누락 첨부 테스트 환경 | 1 예상, 실제 1 | 실제 pg_dump 이후 assets 단계의 ENOENT. 원본 파일을 삭제한 것이 아니라 격리 DB에 잘못된 테스트 저장 경로를 주입 |
| 실제 pg_dump 출력 경로 충돌 테스트 | pg_dump 1 예상, 실제 1 | 새 테스트 .partial 안의 파일 경로를 디렉터리로 만들어 실패 주입. 이전 정상 백업 보존 |
| `npm run build` | 0 | 언어/주석 lint·contracts·Widget·API·Admin 빌드 |
| `npm run test:environment` | 0 | 7 tests/7 pass |
| `npm run db:check` | 0 | 원본 API 실행 역할의 관리자 속성·소유권·특권 상속 모두 없음 |
| `node .local/backup-final-state.mjs` | 0 | 정상 원본 백업 재해시·원본 자료 수 유지·복원 DB 보존·외부/예약 비활성 확인 |

[단위 로그](19-backup-unit-final.log), [통합 로그](19-backup-integration.log), [통합 증거](19-backup-integration.json), [실제 CLI 결과](19-cli-results.json), [실패 CLI 결과](19-failure-cli.json), [최종 상태/해시](19-backup-final-state.json)에 기록했다. 8 tests에는 7개 하위 테스트와 상위 테스트가 포함된다. 의도한 실패는 상위 검사가 예상 오류/종료 코드를 확인한 경우만 통과로 판정했다.

원본 정상 백업 ID는 20261126T103216831Z_849d385411b8다. manifest SHA-256은 24d77fa2065b40188818ea278b48a773604f8de9db9a78856aadec06e06c66ba이며, database.dump는 43095 bytes, SHA-256 b73de5a3f2e6770d1476cc05652bd4f6ca73d4964a8d37c80783a6d8a8353467이다. 실제 DB 덤프·manifest·첨부는 Git 제외 .local에 보관하고 결과 문서에는 데이터/자격 증명 원문을 넣지 않았다.

원본 DB의 피드백·댓글·첨부는 작업 전후 모두 0개다. 첨부 없는 DB의 성공을 첨부 복원 성공으로 확대하지 않았다. 첫 복원 DB에만 테스트 PNG·DOM JSON·HTML·댓글을 추가하고 다시 백업/복원해 실제 비어 있지 않은 파일 3개와 본문을 검증했다. 스냅샷을 내보낸 뒤 추가한 네 번째 파일과 새 피드백은 복원본에서 제외돼 같은 시점으로 복원됐다.

테스트의 외부 경로 복사는 .local 아래 별도 테스트 폴더다. 실제 외부 디스크/공유/클라우드의 접근 성공으로 표시하지 않는다. 변조 검사는 정상 백업의 별도 테스트 복사본에만 수행했다. 정상 백업·기존 첨부를 변경하지 않았다.

## 변경 파일

- `scripts/backup.mjs`: 수동/스케줄러 실행용 백업, SHA-256 봉인/검사, 외부 경로 복사, 새 DB 복원, 정책/활성화 판정, 실패 결과.
- `tests/backup.test.mjs`, `tests/backup-integration.test.mjs`: 설정·변조·실패 CLI와 실제 DB/첨부/동시 쓰기/권한 검증.
- `package.json`, `scripts/test-all.mjs`: backup:create/verify/restore/plan와 단위/통합 테스트 명령. 일반 검증에 단위 검사를 연결. 새 DB를 만드는 통합 검사는 명시적으로 실행.
- `.env.example`, 로컬 `.env`: 사용자가 지정한 정책, 로컬 경로, 미지정 외부 경로, 비활성 플래그, 기존 PostgreSQL 도구 해시 목록.
- `docs/security/backups.md`, 롤백/저장 아키텍처·README·결과 01/13/19: 실행 절차·정책·실제 결과와 후속 경계.

API·Admin·Widget 업무 코드, 기존 SQL, 기존 인증 및 DB 권한, BoilerOps 원본은 변경하지 않았다. 새 의존성·패키지 버전·lock 갱신 없음. 기존 파일/데이터 삭제 없음. 실패/성공 검증에서 새로 생긴 복원 DB 5개와 백업·검증 파일도 삭제하지 않았고 [최종 상태](19-backup-final-state.json)에 목록을 남겼다.

## 최초 실패와 수정

1. 최초 단위 검사에서 기존 드라이브 루트에 mkdir를 반복 호출하는 Windows 경로 처리가 실패했다. 존재하는 디렉터리는 lstat로 검사하고 없는 경로만 생성하도록 수정했다. [최초 로그](19-backup-unit-first.log)는 보존했고 3개 검사를 재실행해 통과했다.
2. 최초 통합 검사는 실제 7개 하위 항목이 모두 통과했으나 결과 개수의 기대값을 8로 적어 상위 테스트가 실패했다. 하위 7개로 바로잡고 전체 8 tests를 새 복원 DB에서 재실행했다. [최초 로그](19-backup-integration-first.log)와 생성된 DB/파일을 보존했다.

## 남은 단계와 위험

- 운영 전환 보류: 실제 외부 보관은 검증하지 않았다. 외부 경로 확정과 복사/해시/독립 복원은 실제 운영 배포 준비 단계에서 검토하며 현재 경로 요청은 중단한다.
- 예약 등록/정기 실행 비활성: 외부 보관 검증 전에는 등록하지 말라는 사용자 지시에 따라 보류했다. 실제 OS 예약 트리거·계정 실행 조건·Asia/Seoul 03:00 동작·작업 실패 감지는 아직 검증하지 않았다. 호스트 시간대를 임의로 바꾸지 않았다.
- 보존 기간은 30일 설정만 적용했다. 기존 백업 삭제 승인이 없어 자동 삭제는 구현/실행하지 않았다. 만료·실패 자료를 포함해 공간이 증가한다.
- 덤프에는 업무 데이터·계정/세션 해시가 있어 보호된 저장 위치가 필요하다. 외부 암호화·접근 정책·동기화 서비스의 원격 업로드 완료·보관 내구성은 별도 검증 사항이다. 자체 암호화 서비스나 신규 의존성을 추가하지 않았다.
- 역할/ACL·서버 비밀키·.env 복원은 제공하지 않는다. 복원된 DB를 기존 운영 DB나 서비스 연결로 전환하지 않았다. 실제 운영 복구 시간/RTO·대용량 부하·디스크 고갈 복구·프로세스 강제 중단과 240초 타임아웃 상황은 실제 시험하지 않았다.
- 파일 불변/참조 무결성이 깨지면 백업을 실패시킨다. 고아 파일/서버 전체 디렉터리의 백업으로 확대하지 않는다.
- 이번 변경은 CLI 백업 도구이며 제품 API/UI는 미변경이다. 이전 인증·API·브라우저·BoilerOps 결과를 유지하고 새로 재실행했다고 표시하지 않는다. 전체 npm test는 이번에 재실행하지 않았으며 기존 DockSlate 해시 제약도 해결했다고 표시하지 않는다.

외부 리소스 신규 다운로드 없음. 기존 PostgreSQL 17.12 도구 31개와 PNG fixture는 [기존 고정 해시 목록](15-pg-client-hashes.json) 및 독립 배포처 체크섬 확인 기록을 재사용했고 각 native 실행 직전에 SHA-256을 비교했다. 해시 목록이나 기대값을 덮어쓰지 않았다.
