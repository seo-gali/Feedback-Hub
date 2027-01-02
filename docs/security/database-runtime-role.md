# DB 실행 계정과 관리 계정

2026-11-25 로컬 Hub의 권한 분리를 적용했다. 실제 명령·판정은 [검증 결과](../results/17-database-runtime-role.md)에 있다. 운영 서버 설정을 변경했다는 의미는 아니다.

| 설정 | 용도 |
|---|---|
| DATABASE_URL | API 실행 전용 feedback_hub_app. feedback_hub_runtime의 명시적 테이블 권한만 상속 |
| MAINTENANCE_DATABASE_URL | 마이그레이션·최초 관리자 생성·테스트 자료 준비. 기존 로컬 관리 접속 보존 |
| POSTGRES_USER / POSTGRES_PASSWORD | 기존 PostgreSQL 컨테이너 초기 설정. 기존 계정/볼륨 변경 없음 |

API는 시작 시 실제 DB 역할의 superuser·CREATEDB·CREATEROLE·REPLICATION·BYPASSRLS·public CREATE·DB CREATE·소유권·특권 역할 상속을 검사한다. 하나라도 있으면 포트를 열기 전에 종료한다. npm run db:check도 같은 검사를 수행한다. 관리 명령은 MAINTENANCE_DATABASE_URL이 없을 때 API 접속 값으로 대체하지 않는다.

런타임은 프로젝트/연동 설정/구성원/로컬 자격 증명을 조회하고, 기존 업무에 필요한 사용자·세션·피드백·파일/스냅샷·댓글/멘션·이력·알림·증빙을 읽고 기록한다. 프로젝트 설정/자격 증명 쓰기, schema_migrations 조회, DELETE/TRUNCATE는 부여하지 않는다. public 스키마의 영구 테이블 생성과 관리 역할 전환은 실제 거부됐다. PostgreSQL의 기존 PUBLIC 기본 권한은 변경하지 않았다. 프로젝트별 행 접근은 기존 서버 권한 검증을 유지한다.

신규 환경에서는 관리 접속으로 마이그레이션을 먼저 실행한다. [권한 SQL](database-role-review.sql)은 두 역할이 없는 환경의 생성/권한 부여안이며, 동일 역할이 이미 있으면 중단한다. DB 관리 도구에서 앱 전용 비밀번호를 별도로 지정하고 DATABASE_URL에 설정한다. 같은 관리자 비밀번호를 앱 계정에 재사용하지 않는다. 적용된 현재 로컬 환경에 SQL을 반복 실행하지 말고 npm run db:check로 확인한다.

두 접속 URL은 모두 서버 비밀이다. 브라우저 공개 환경 변수에 넣지 않는다. 관리 URL과 URL에서 해석한 비밀번호도 이미지/스냅샷/ZIP의 비밀값 마스킹과 클라이언트 산출물 검사 대상이다.

test:db-permissions는 DB_PERMISSION_TEST_DATABASE에 기존 격리 복원 DB 이름을 명시하고 해당 DB에 검증용 런타임 권한을 준비한 경우만 실행한다. 원본 업무 DB를 테스트 자료 저장 대상으로 허용하지 않는다. 이번 검증이 끝난 뒤 복원 DB에 임시로 부여한 앱 권한은 회수했고 원본 Hub의 앱 권한만 유지했다. 데이터/DB/파일은 삭제하지 않았다.

재검증 시에는 복원 DB에 권한 SQL의 GRANT 부분만 적용해 준비한다. 역할 생성 부분은 반복 실행하지 않는다. 테스트 종료 후 해당 복원 DB에서 런타임 그룹에 추가한 테이블·스키마·명시적 CONNECT 권한만 회수하고 원본 Hub 권한은 유지한다. 실제 자격 증명은 명령 인수나 결과 문서에 쓰지 않는다.

## 구성원 등록 권한

006_project_members.sql은 실행 역할에 project_members 조회 권한과 register_project 함수 실행 권한이 이미 있으면 아래 권한을 부여한다. 실행 역할을 나중에 생성한 환경은 기존 권한 설정 후 추가한다. project_members와 local_credentials에 직접 쓰기 권한은 부여하지 않는다.

```sql
GRANT EXECUTE ON FUNCTION public.add_project_member(UUID,UUID,TEXT,TEXT,TEXT) TO feedback_hub_runtime;
```

## 관리자 작업 기록

007_admin_audit.sql은 프로젝트, 구성원, 연동 설정, 로그인 계정의 추가·변경·삭제를 `admin_audit_log`에 남긴다. 트리거로 기록하므로 DB에서 직접 바꾼 내용도 남는다. 직접 바꾼 경우 `actor_id`는 비어 있고 `database_user`로 구분한다.

- 바뀐 항목의 이름만 저장한다. 비밀번호 해시와 바뀐 값은 저장하지 않는다.
- API 실행 계정에는 조회·추가·수정·삭제 권한이 없다. 관리 접속으로만 조회한다.
- 피드백 상태·담당자 변경, ZIP 내려받기, 수정 증빙은 기존 `feedback_events`에, 로그인과 로그아웃 시각은 `admin_sessions`에 남는다.

```sql
SELECT l.occurred_at,u.display_name,l.database_user,l.table_name,l.operation,l.target,l.changed_fields
FROM admin_audit_log l LEFT JOIN users u ON u.id=l.actor_id ORDER BY l.occurred_at DESC LIMIT 50;
```
