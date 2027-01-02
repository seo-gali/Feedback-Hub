# Docker 저장 공간 실측 및 PostgreSQL 버전 통합 계획

2026-12-14 · DockSlate 로컬 엔진 읽기 전용 조사

## 판단

최초 조사에서는 17 유지를 권장했다. 이후 사용자가 미사용 빌드 캐시 전체 삭제와 Hub의 18 전환을 승인했다. [후속 작업](#후속-작업)에 실제 검증 결과를 기록했다. 기존 17 컨테이너와 볼륨을 보존하는 동안 이미지 회수량은 0 B다.

## 실측

| Docker 항목 | 전체 수 | 활성 또는 참조 수 | 용량 | 회수 가능 표시 |
|---|---:|---:|---:|---:|
| 이미지 | 8 | 8 | 5.067 GB | 0 B |
| 컨테이너 | 9 | 4 | 330.5 MB | 328.6 MB |
| 로컬 볼륨 | 19 | 6 | 382.1 MB | 12.13 MB |
| 빌드 캐시 | 86 | 0 | 2.324 GB | 1.485 GB |

| 이미지 | ID 앞 12자리 | 고유 용량 | 공유 용량 | 참조 |
|---|---|---:|---:|---:|
| postgres:17-alpine | 526f86d93c6e | 424.3 MB | 0 B | 1 |
| postgres:18.6-alpine | 10a5c69a8303 | 433.4 MB | 0 B | 1 |

두 이미지의 고유 용량 합은 857.7 MB다. Hub 데이터 볼륨은 별도로 146.2 MB이며 통합으로 확보되는 용량에서 제외한다. 기존 17 컨테이너를 롤백용으로 보존하는 동안 이미지 절감량은 0이다. 18도 현재 다른 프로젝트와 동일한 이미지 ID를 사용할 수 있을 때만 위 추정이 성립한다.

[Docker 용량 표시 기준](https://docs.docker.com/reference/cli/docker/system/df/)에 따른 엔진 수치다. 호스트에서 즉시 늘어나는 여유 공간과 SSD 물리 쓰기량은 측정하지 않았다. 캐시를 지우면 이후 재빌드 비용과 쓰기가 늘 수 있다. 중지된 컨테이너나 미참조 볼륨도 보존할 데이터가 있을 수 있으므로 자동 정리 대상에서 제외한다.

## 전환을 승인할 때의 순서

1. 프로젝트의 17 고정 기준 변경을 승인받고 18 이미지의 전체 다이제스트와 배포 출처를 확인한다. 다른 프로젝트의 컨테이너·계정·볼륨과 분리한다.
2. 새 격리 환경에서 Compose 이미지와 마운트 경로를 함께 검토한다. 현재 17의 마운트는 `/var/lib/postgresql/data`다. [공식 이미지의 18 기준](https://github.com/docker-library/docs/blob/master/postgres/README.md)에 따라 새 볼륨은 `/var/lib/postgresql`에 마운트하고 기본 데이터 경로는 `/var/lib/postgresql/18/docker`로 둔다. 기존 볼륨을 18에 직접 연결하지 않는다.
3. `scripts/backup.mjs`의 17 전용 서버 검사와 백업·복원 도구, `scripts/workflow-local.mjs`의 격리 도구 목록, 설치 문서와 검증 기록을 검토한다. 승인한 버전별 도구 해시와 출처를 추가하고 17 복구 경로를 유지한다.
4. [PostgreSQL 메이저 버전 이전 절차](https://www.postgresql.org/docs/18/upgrading.html)에 따라 논리 백업을 새 환경에 복원한다. DB와 첨부의 동일 시점, 행 수·시퀀스·소유권·권한·첨부 해시를 대조한다. 인증·프로젝트 격리·Widget·Rust·Codex 회귀와 18 백업 재복원을 확인한다.
5. 실제 전환 전 쓰기 중단 구간과 롤백 기준을 확정한다. 전환 후 새 쓰기가 생긴 경우 반영 방법도 정한다. 기존 17 이미지·컨테이너·데이터는 별도 정리 승인 전까지 보존한다.

## 실행 근거

- 02번 매니페스트 대조 결과 기본 DockSlate 래퍼는 해시가 달라 실행하지 않았다. 검증된 `libexec/docker.exe`의 SHA-256은 `ef32a3d23b23502963bdad2f18c47c1eb31ac2f69ad8624cecd35d66dba9202e`다.
- `docker --host <로컬 DockSlate 파이프> system df` 격리 계정 연결 거부, 종료 1. 승인된 사용자 환경에서 동일 CLI 해시 재대조 후 `system df`와 `system df -v` 조회 성공, 종료 0. 드라이브 여유 공간은 .NET DriveInfo로 조회했다.
- 코드·DB·도구 변경, 이미지 내려받기, 정리, 컨테이너 조작, 복원·전환은 실행하지 않았다.

## 격리 전환 검사에 사용할 로컬 이미지

Docker Engine의 기존 linux/amd64 이미지 ID와 RepoDigest를 대조했다. 아래 크기는 엔진의 고유 용량 표시값이다. 외부 다운로드나 레지스트리 서명 검증은 하지 않았다. 원격 태그를 다시 받지 않고 실행 전 로컬 다이제스트를 대조한다.

| 공식 저장소 | 태그 | 크기 | SHA-256 |
|---|---|---:|---|
| [postgres](https://hub.docker.com/_/postgres) | 17-alpine | 424.3 MB | 526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32 |
| [postgres](https://hub.docker.com/_/postgres) | 18.6-alpine | 433.4 MB | 10a5c69a83035ab5239f5620d708520e8b28f5aa1f2b20143e6024532edadfb5 |

## 후속 작업

- `system df -v`, `ps -a`, `volume ls --filter dangling=true` 및 볼륨 메타데이터 조회 종료 0. 재조회 시 볼륨 18개 중 미참조 12개는 모두 0 B였다. 중지된 BoilerOps Kafka와 SQLPVI의 MSSQL 2개·MariaDB·PostgreSQL은 다른 프로젝트의 서비스이므로 보존했다.
- `builder prune --all --force` 종료 0. Docker 보고값 2.324 GB 회수, 후속 `system df`에서 빌드 캐시 86개 → 0개, 0 B. 사전 회수 가능 추정치 1.485 GB와 차이가 있었다. 호스트 SSD 여유 공간 증가량은 미측정이다.
- 임시 `docker run --rm --pull never --network none`에서 tmpfs를 사용했다. 17에 001~005와 권한 SQL을 적용하고 합성 피드백 1건을 생성했다. 첫 실행은 줄바꿈 처리 오류로 종료 1, 수정 후 18.6에 복원하고 18에서 재백업·재복원하여 두 DB의 테스트 행과 권한 확인, 종료 0. Alpine locale 경고가 있었다.
- 17은 `feedback-hub-postgres-1`, 기존 볼륨 `feedback-hub_feedback_pgdata`다. 초기 조회에서 마이그레이션 4개, 프로젝트 1개, 피드백·댓글·첨부 0건, 다른 클라이언트 0개였다. 과거 복원 DB 7개는 17에 보존했다.
- 별도 Compose 프로젝트 `feedback-hub18`을 55433에 생성했다. 후보 설정은 [docker-compose.pg18.yml](../../docker-compose.pg18.yml)이다. 새 볼륨 `feedback-hub18_feedback_pgdata`에만 썼다. 기존 17과 다른 프로젝트의 컨테이너는 변경하지 않았다.
- Windows 백업 도구 경로 누락으로 `node scripts/backup.mjs create` 종료 1, EDB 18.6 체크섬 조회는 403이었다. 컨테이너 도구 선택 경로를 추가했다. [도구 목록](29-pg-container-tools.json) SHA-256 `bacfdfd49df064bffcfefb53e70add2670d8adc659d91801d47119248aaa2f3a`. 기존 기본 도구 목록은 유지했다. 컨테이너 경로의 백업 재시도는 Windows 연결 거부로 종료 1. `node --test tests/backup.test.mjs` 3/3 통과, 종료 0. 이 테스트는 실제 컨테이너 백업까지 보장하지 않는다.
- 검증된 Docker CLI와 컨테이너 내부 도구로 `pg_dump -Fc --no-owner --no-acl`, `pg_restore --exit-on-error --single-transaction --no-owner --no-acl`을 수행했다. 전환 전용 덤프 `.local/backups/pg18-source-20261214/source.dump`는 43,095바이트, SHA-256 `771e9cfc3f8a96118f5ec77c66387cb4bad01b8eba859a251f3d908b3cca5517`이다. 보관본 해시 재대조 성공. 이 덤프에는 역할 및 권한이 없으며 정기 백업 형식과 구분한다.
- 전환 직전 16개 public 테이블의 행 수와 정렬한 JSONB 행의 SHA-256을 각각 대조해 일치했다. 18에만 권한 SQL 및 005를 적용했다. 앱 역할의 프로젝트 읽기·활동 등록 권한과 DELETE·스키마 CREATE 금지, 마이그레이션 5개, 17 원본 재대조 통과, 종료 0. 비교 결과 전체 해시는 `76f8db071140c8570ccd503fc6c133e7666769c7845d9d027b613880ef213cfc`이다. 17이 이후 변경되면 후보를 그대로 전환하지 않는다.

## 12월 14일 전환 중단 지점

Compose 설정 검사 종료 0. 18.6 컨테이너 내부 TCP에서 실제 앱 계정으로 인증, 프로젝트 1개와 피드백 0건 확인, DELETE 및 스키마 CREATE 권한 없음. 양쪽 `pg_isready` 성공. Windows 루프백에서는 55432와 55433에 수신 소켓이 없고 TCP 연결이 모두 거부됐다. 18 후보 재시작과 사용자 측 DockSlate 재시작 후에도 동일했다. 정확한 전달 실패 원인은 미확인이다. 다른 프로젝트가 사용하는 WSL 전체 종료나 방화벽 변경은 하지 않았다.

당일에는 기본 Compose와 .env를 유지했다. 기존 17은 마이그레이션 004까지 적용된 상태이므로 복귀 시 앱과 스키마의 호환성도 확인한다.

## 2026-12-15 로컬 기본 DB 전환

Windows 루프백 두 포트가 열렸다. 복구 원인은 미확인이다. 17과 18의 앱·관리 계정 접속 성공. 17 원본의 16개 테이블 해시가 12월 14일과 동일했다. 18에서 005가 추가한 열, 개발 세션 테이블, 마이그레이션 한 행을 제외해 기존 16개 테이블과 대조했고 모두 일치했다. 당시 다른 DB 클라이언트는 없었다.

- `scripts/backup.mjs`의 `createBackup → verifyBackup → restoreBackup` 종료 0. 백업 ID `20261215T101321723Z_e0d68ac8ccef`, 매니페스트 SHA-256 `5cadf43664aabe471b4d7f727d4e6d23aadb94eaba6234a9b6d7039f30330344`. 테이블 17개, 첨부 0건. 18의 독립 복원 DB `feedback_backup_restore_c8cbff3e6ef6421e`에서 스키마와 데이터 대조 통과. 증거 `.local/backup-restores/20261215T101337967Z_fa668e022785/result.json`.
- Admin 미리보기 5174와 복원 DB를 사용한 `node --import tsx --test --test-concurrency=2 --test-force-exit --test-timeout=120000`에 auth, auth-remaining, feedback, comments, notifications, files, workflow, widget의 8개 테스트 파일을 전달했다. 실행 준비 중 출력 인코딩 오류, Vite 임시 디렉터리 EPERM으로 각각 종료 1. UTF-8 입력과 승인된 사용자 환경에서 57/57, 종료 0. 증거 `.local/workflow/pg18-api-1797329842848.txt`.
- 기존 55432 포트 전환 직전 DockSlate 관리 파이프가 사라져 컨테이너 변경 전에 중단했다. 대신 18의 기존 55433 포트를 유지해 로컬 .env 실행·관리 URL과 백업 설정, Compose 기본 프로젝트를 전환했다. 기본 Compose 설정 검사와 실행 역할 검사 종료 0. 프로젝트 이름은 feedback-hub18, 볼륨은 feedback-hub18_feedback_pgdata다. 17의 Compose 원본은 `.local/backups/pg18-source-20261214/compose17.yml`에 보관했다.
- 전환 후 임시 API 포트 4198에서 smoke 및 관리자 세션 검사. 첫 시도에서 검사 코드의 CSRF 필드 경로 오류로 로그아웃 403, 종료 1. 해당 검사 세션 1건 폐기 후 올바른 필드로 재실행. 비인증 401, 로그인·대시보드·로그아웃 200, 이전 세션 401, 종료 0. 증거 `.local/workflow/smoke-2026-12-15T10-23-52.237Z-92d6196c-f699-42ca-870a-fb3d8c347062.json`. smoke 파일은 건강 검사만 기록한다.
- Microsoft Windows 기본 WSL 실행 파일은 [Microsoft WSL](https://learn.microsoft.com/windows/wsl/)의 `C:\Windows\System32\wsl.exe`, 버전 10.0.26100.8737, 274432바이트, SHA-256 `51D92E6E565162F4A84F2C9B34CC320AE24F3D5A2C6141FAC4B8D122B05146FC`, 서명 Microsoft Windows Valid. 외부 다운로드 없음.
- DockSlate Ubuntu 24.04의 기존 [Docker CE CLI](https://download.docker.com/linux/ubuntu/)는 dpkg-query 기준 `docker-ce-cli 5:29.8.2-1~ubuntu.24.04~noble`, `/usr/bin/docker`, 47253395바이트, SHA-256 `5fbf1d65d05315a4e89f561fee89731cec1f95094b86a56fac47e240edbf7bac`. 설치 당시 다운로드 URL과 원격 서명은 미확인이다. Windows 파이프와 별개인 로컬 소켓 확인에 사용한다.
- WSL에서 Docker CLI 해시와 패키지 무결성, 두 컨테이너 이미지와 볼륨, 18 건강 상태와 포트를 대조했다. 기존 17의 사용자 연결 0건 확인 후 `docker stop --timeout 60 feedback-hub-postgres-1` 종료 0. 볼륨과 컨테이너, 이미지, 전환 전 백업 보존. 이미지 공간은 회수하지 않았다.

## 2026-12-18 전환 후 확인

Windows 루프백은 55433만 수신했다. 사용자 계정에서 검증한 WSL Docker CLI의 `ps -a` 종료 0. 18은 healthy, 17은 Exited (0)이다. Windows DockSlate 관리 파이프가 0개라 기존 컨테이너 백업 경로에서 엔진에 연결할 수 없었다. 파이프가 없을 때만 고정된 WSL·Docker 해시를 확인하고 DockSlate 배포판의 로컬 소켓으로 연결하도록 변경했다. 파이프가 여러 개거나 접근이 거부되면 중단한다. 백업 저장 경로와 예약·보존 정책은 유지했다.

사용자 환경에서 `scripts/backup.mjs`의 `createBackup → verifyBackup → restoreBackup` 종료 0. 백업 ID `20261218T104426051Z_c8cf70cec4ae`, 매니페스트 SHA-256 `d385e9b9a8d742ba5afdfb17f5424aa6410b4b103b7561f265e499d13f023c97`. 복원 DB `feedback_backup_restore_07d3138a218f4190`의 17개 테이블과 스키마 일치. 첨부 0건이어서 실제 첨부 복사는 이번에 확인하지 못했다. 결과는 `.local/backup-restores/20261218T104427021Z_7486b0f17110/result.json`이다.

## 2026-12-18 PostgreSQL 17 이미지 회수

전환 전 덤프 SHA-256과 compose17.yml 존재를 확인했다. 18 healthy와 이미지 ID, 17의 정상 중지 상태·단독 참조·원본 볼륨을 확인한 뒤 검증된 WSL Docker CLI에서 `docker rm feedback-hub-postgres-1`, `docker image rm postgres:17-alpine`을 실행했다. 모두 종료 0이다. 강제 제거와 볼륨 삭제 옵션은 사용하지 않았다.

`docker system df`의 이미지 합계가 6개 4.403 GB에서 5개 3.979 GB로 약 424 MB 줄었다. Windows SSD의 실제 빈 공간 변화는 측정하지 않았다. `docker volume inspect feedback-hub_feedback_pgdata`와 18 건강 검사도 종료 0이다. 17을 복구하려면 위의 고정 다이제스트 이미지가 다시 필요하다. 17 볼륨을 18에 직접 연결하지 않는다.

### 17 원본과 로컬 백업 정리 (2027-01-02)

사용자 지시로 `.local/backups`의 백업 4개(`pg18-source-20261214` 포함)와 결과 파일을 삭제했다. 삭제 후 `docker volume ls`에 `feedback-hub_feedback_pgdata`가 없는 것을 확인했다. 볼륨이 언제 없어졌는지는 확인하지 못했다. 17로 되돌릴 자료는 이 PC에서 더 확인되지 않으며, 현재 데이터는 `feedback-hub18_feedback_pgdata`에 있다.
