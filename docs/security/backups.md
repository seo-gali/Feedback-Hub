# PostgreSQL·첨부 백업

현재 로컬 백업·SHA-256 검사·격리 복원을 실제 검증했으며 사용자의 2026-11-26 지시로 현 단계 백업 작업을 종료했다. 외부 경로 요청·예약 등록·보존에 따른 삭제는 중단하고 실제 운영 배포 준비 시 검토한다. BACKUP_EXTERNAL_DIR 공백과 예약/자동 삭제 비활성 상태를 유지한다. [실행 결과](../results/19-scheduled-backups.md)를 참조한다.

## 정책

| 환경 변수 | 승인된 설정 |
|---|---|
| BACKUP_FREQUENCY | daily |
| BACKUP_TIME | 03:00 |
| BACKUP_TIME_ZONE | Asia/Seoul |
| BACKUP_RETENTION_DAYS | 30 |
| BACKUP_LOCAL_DIR | ./.local/backups |
| BACKUP_EXTERNAL_DIR | 미지정 |
| BACKUP_SCHEDULE_ENABLED | false |
| BACKUP_PG_MANIFEST | docs/results/29-pg-container-tools.json |
| BACKUP_PG_MANIFEST_SHA256 | bacfdfd49df064bffcfefb53e70add2670d8adc659d91801d47119248aaa2f3a |

30일은 보존 정책으로 기록한다. 기존 백업을 삭제하라는 승인은 없으므로 만료·실패·임시 백업도 자동 삭제하지 않는다. 사용량은 계속 증가할 수 있다. API의 프로젝트 2 GiB 한도가 백업 공간까지 제한하지 않는다.

DB는 기존 MAINTENANCE_DATABASE_URL로 읽고 API의 DATABASE_URL·인증·역할 권한을 변경하지 않는다. DB 접속 비밀번호는 하위 pg_dump/pg_restore 프로세스의 환경에만 전달한다. 명령 인수·결과 문서·로그에는 넣지 않는다. .env나 서버 비밀키 파일을 백업에 복사하지 않는다. 덤프에는 실제 업무 데이터·로그인 비밀번호 해시·세션 해시가 포함되므로 비공개로 보관한다. 접근 권한을 완화하지 않으며 외부 저장소의 암호화/접근 정책은 경로 확정 뒤 검토한다.

## 실행

API의 기존 파일 검증 함수와 컴파일 결과를 재사용하므로 준비된 Node 24 의존성과 `npm run build` 결과가 필요하다. PostgreSQL 18.6은 `BACKUP_PG_CONTAINER=feedback-hub18-postgres-1`과 DockSlate 사용자 엔진 연결이 필요하다. 실행 전 CLI와 이미지, 로컬 포트, 컨테이너 내부 도구 해시를 확인한다. 엔진 연결 실패 시 기존 백업을 보존하고 중단한다. 17 원본 복구 절차에는 이전 15번 도구 목록을 유지한다. 새 도구를 내려받거나 설치하지 않는다.

```powershell
npm run backup:plan
npm run backup:create
```

create의 마지막 JSON에는 backupId·directory·manifestSha256·localVerified·external 상태가 나온다. 종료 0은 해당 실행의 로컬 백업이 검증됐다는 뜻이며, 외부 경로 미지정이면 external.verified는 false다. 외부 경로를 설정한 뒤 해당 경로 복사가 실패하면 로컬 봉인이 끝났어도 전체 실행은 종료 1이다.

각 실행은 새 UUID 경로에만 쓴다.

```text
.local/backups/
  <backup-id>/
    database.dump
    assets/<feedback-uuid>/<asset-uuid>
    manifest.json
    COMPLETE.json
  <backup-id>.result.json
  <failed-backup-id>.partial/
  <failed-backup-id>.result.json
```

REPEATABLE READ READ ONLY에서 내보낸 PostgreSQL 스냅샷을 pg_dump에도 전달한다. 같은 스냅샷에 있는 첨부 메타데이터만 읽어 파일의 크기·해시·경로를 검증하고 복사한다. 현재 파일은 UUID 배타 생성 후 수정하지 않는 계약이므로 나중에 생긴 첨부가 기존 복원 시점에 섞이지 않는다. 참조 파일이 없거나 변조됐다면 정상 완료로 표시하지 않는다. 참조 없는 고아 파일과 .env는 복사하지 않는다.

테이블별 행 수·정규화된 행 해시·스키마/제약/인덱스 해시는 비공개 manifest에 보관한다. 모든 파일 해시와 manifest 봉인을 검증한 뒤 .partial 디렉터리를 최종 이름으로 바꾼다. 결과 파일은 매 실행마다 새로 생성하며 이전 정상 백업·상태 파일을 덮어쓰지 않는다. 같은 DB에서 중복 백업은 세션 advisory lock으로 차단한다.

## 무결성과 복원

```powershell
npm run backup:verify -- "<백업 디렉터리>" "<기록한 manifest SHA-256>"
npm run backup:restore -- "<백업 디렉터리>" "<기록한 manifest SHA-256>"
```

기대 해시는 원래 정상 생성 결과에서 얻는다. 검사가 실패했다고 현재 파일의 해시를 다시 계산해 기대값으로 바꾸지 않는다. 해시는 무결성 검사이며 출처 인증이나 외부의 임의 SQL 덤프 실행 승인이 아니다. 출처를 알고 생성 기록과 대조되는 백업만 복원한다.

restore는 무결성을 먼저 검사하고 매번 새로운 feedback_backup_restore_<uuid> DB와 .local/backup-restores/<run-id>/assets를 만든다. 기존 DB 이름을 지정하는 옵션·--clean·기존 경로 덮어쓰기는 제공하지 않는다. 16개 테이블의 행/스키마와 모든 참조 첨부를 검증하고 결과 JSON을 별도 저장한다. 실패한 신규 DB·파일도 삭제하지 않는다.

덤프는 --no-owner·--no-acl 방식이다. 클러스터 계정·DB 역할·접근 권한을 복원한 것으로 보지 않는다. 복원 DB에 API 계정의 테이블 권한을 자동 부여하지 않으며 서비스의 연결 대상을 전환하지 않는다. 실제 운영 복원 전환은 별도 작업이다.

## 외부 경로와 예약의 활성화 경계

BACKUP_EXTERNAL_DIR에는 사용자가 승인한 절대 폴더 경로를 지정한다. 별도 디스크·OS가 인증한 공유 폴더·동기화 폴더의 파일 시스템 경로를 지원하며 서비스 API나 인증 토큰은 추가하지 않는다. 원본 첨부/로컬 백업과 중첩되는 경로·심볼릭 링크·상대 경로는 거부한다.

외부 복사는 UUID 경로의 새 .partial에만 쓰고 복사 후 전체 해시를 재검사한 뒤 확정한다. 외부 경로의 접근 실패·저장 실패·검증 실패는 종료 1이며 기존 정상 백업을 보존한다. 같은 디스크의 테스트 폴더에서 복사 코드를 시험한 것은 실제 외부/원격 보관 성공이 아니다. 동기화 폴더의 로컬 쓰기 성공도 원격 업로드 완료를 보장하지 않는다.

현재 BACKUP_EXTERNAL_DIR는 비어 있고 BACKUP_SCHEDULE_ENABLED는 false다. 예약 작업을 등록하는 코드와 OS 변경은 이번에 실행하지 않았다. 외부 경로가 확정되면 수동 create로 실제 외부 복사를 검증하고 plan으로 그 경로의 정상 생성 기록과 현재 파일 해시를 다시 확인한다. 그 후 사용자가 활성화한 설정과 Asia/Seoul 03:00 정책으로 OS 예약 등록·실제 예약 실행을 별도 검증한다.

스케줄러용 실행 명령은 `node scripts/backup.mjs create --scheduled`다. 외부 경로·현재 무결성 검증·활성화 설정 중 하나라도 없으면 백업을 시작하지 않고 종료 1로 차단한다. 이 명령의 준비 판정이 OS 예약 등록/동작 검증을 대신하지 않는다. 호스트 시간대를 임의로 변경하지 않는다.

## 실패 확인

정상 종료 0, 실패 종료 1이다. stdout/stderr의 JSON과 새 `<backup-id>.result.json`을 확인한다. 원시 DB 오류·native stderr는 로그에 저장하지 않는다. 고정된 errorCode와 stage, pg_dump/pg_restore 종료 코드로 실패를 구분한다.

- BACKUP_TOOL_INTEGRITY: 기존 실행 파일/manifest 해시 불일치. 도구를 실행하지 않는다.
- BACKUP_ALREADY_RUNNING: 같은 DB의 다른 백업이 실행 중이다.
- BACKUP_AUTHENTICATION / BACKUP_DB_PERMISSION: DB 자격 증명/조회 권한 문제다. 값을 로그에 쓰지 않는다.
- BACKUP_NATIVE_FAILED / BACKUP_TOOL_TIMEOUT: native 종료 실패 또는 240초 기술적 제한이다. 부분 파일은 보존한다.
- BACKUP_INTEGRITY / BACKUP_MANIFEST_INTEGRITY: 바이트/봉인 불일치다. 복원하지 않는다.
- ENOENT / EACCES / ENOSPC / BACKUP_DIRECTORY_UNSAFE: 파일 누락·접근·공간·안전하지 않은 경로다.
- BACKUP_SCHEDULE_NOT_READY: 외부 보관/활성화가 미충족이다.

실패 로그를 감시해 운영자에게 전달하는 외부 알림 서비스는 추가하지 않았다. 정기 실행 활성화 단계에서 OS 작업 실패 감지까지 함께 확인해야 한다.
