# 로컬에서 Feedback Hub 열기

## DockSlate에서 켜기

DockSlate의 컨테이너 화면에서 `feedback-hub18` 그룹 줄의 시작 버튼을 누르면 DB, API, 관리 화면이 함께 켜집니다. 그룹 버튼은 그룹 줄에 마우스를 올리면 나타납니다. 켜진 뒤 [관리 화면](http://127.0.0.1:5174)을 엽니다.

컨테이너를 처음 만들 때와 코드를 바꾼 뒤에는 루트에서 다음 명령을 실행합니다. `.env`와 `.local/storage` 폴더가 있어야 합니다.

```powershell
docker compose up -d --build --wait
```

- `.env`를 바꾼 뒤에는 `hub` 컨테이너를 다시 시작합니다. `VITE_`로 시작하는 값은 위 명령으로 다시 빌드해야 반영됩니다.
- `hub` 컨테이너는 4000과 5174 포트를 사용합니다. `pnpm dev`나 `pnpm verify:full`을 실행하기 전에 `docker compose stop hub`로 멈춥니다.
- 새 마이그레이션은 자동으로 적용되지 않습니다. `pnpm db:migrate`를 따로 실행합니다.
- DB 데이터는 `feedback-hub18_feedback_pgdata` 볼륨에 있습니다. 컨테이너를 지워도 남지만 볼륨을 지우면 사라집니다.

## 터미널에서 켜기

Node.js 26.15.1 이상(26.x), pnpm, PostgreSQL 18을 사용합니다. 의존성 설치와 [DB 권한 설정](security/database-runtime-role.md)을 마친 뒤 [환경 변수 예시](../.env.example)를 참고해 루트의 `.env`에 실행 계정과 관리 계정을 구분해 설정하세요.

새 작업 공간에서는 pnpm 12.26.0으로 루트에서 `pnpm install --frozen-lockfile --ignore-scripts`를 실행한다. 내부 계약 패키지를 먼저 `pnpm --filter @feedback-hub/contracts build`로 빌드한다. 새 DB에는 관리 계정으로 `pnpm db:migrate`를 실행하고 006까지 적용되었는지 확인한다. 실행 역할 생성이 나중이면 [권한 설정](security/database-runtime-role.md)의 함수 권한도 적용한다.

첫 번째 터미널에서 DB 연결을 확인하고 API를 시작합니다.

```powershell
pnpm --filter @feedback-hub/api db:check
pnpm --filter @feedback-hub/api dev
```

두 번째 터미널에서 관리 화면을 실행합니다.

```powershell
pnpm --filter @feedback-hub/admin dev
```

[관리 화면](http://127.0.0.1:5174)에서 로그인한 뒤 프로젝트를 선택하세요. [API 상태](http://127.0.0.1:4000/api/health)도 확인할 수 있습니다.

개발 서버 대신 빌드 결과를 확인하려면 5174 포트를 비우고 다음 명령을 실행하세요.

```powershell
pnpm --filter @feedback-hub/admin build
pnpm --filter @feedback-hub/admin preview --host 127.0.0.1 --port 5174 --strictPort
```

## 환경 변수

`.env.example`을 `.env`로 복사한 뒤 `REPLACE_WITH_`로 시작하는 값을 바꿉니다. 묶음은 `.env.example`의 순서와 같습니다.

| 묶음 | 항목 | 설명 |
| --- | --- | --- |
| 필수 | `DATABASE_URL` · `MAINTENANCE_DATABASE_URL` · `POSTGRES_*` | DB 주소와 계정 |
| 필수 | `API_ALLOWED_ORIGINS` · `FEEDBACK_INTEGRATION_SECRET_BOILEROPS` | 접속을 허용할 화면 주소, 프로젝트 연동 비밀값 |
| 필수 | `RATE_LIMIT_*` · `PROJECT_STORAGE_LIMIT_BYTES` | 요청 수와 저장 용량 제한. 예시 값을 그대로 사용해도 됩니다. |
| 선택 | `NODE_ENV` ~ `OPERATIONAL_TEST_DATABASE` | 기본값이 있거나 특정 검사에서만 사용합니다. |
| 백업 | `BACKUP_*` | 백업 명령을 사용할 때 필요합니다. [백업 절차](security/backups.md) |
| 최초 관리자 | `ADMIN_ID` · `ADMIN_PW` | 관리자 계정을 처음 만들 때만 사용합니다. 이후 값을 바꿔도 로그인 비밀번호는 바뀌지 않습니다. |

[시스템 구조](architecture/system.md) · [데이터와 권한](architecture/data-and-auth.md) · [검증 자동화](results/31-workflow-ops.md) · [검증 기록](results/README.md) · [백업과 복원](security/backups.md)
