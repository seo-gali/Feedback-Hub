# Feedback Hub REST API 계약 v1

> 구현 기준: `.project/plan.md`; 기본 접두사 `/api/v1`. 변경 시 이 파일과 SDK를 함께 수정한다.

## 인증

- `Authorization: Bearer <JWT>`: 호스트의 요청자. 발급 주체·프로젝트·서명·만료 검증.
- Hub Admin: HttpOnly 쿠키 기반 로그인. CSRF 방어와 Origin 검사 적용.
- 허용 출처는 서버 설정으로 제한하지만, CORS 허용 자체가 인증이나 프로젝트 접근 권한을 의미하지 않는다.

### Hub 세션 계약

- `POST /auth/login`: JSON `{ "login_name": "...", "password": "..." }`. 로그인 이름은 앞뒤 공백 제거·소문자로 정규화한다. 허용된 `Origin`이 필요하다.
- 로그인 및 `GET /auth/me` 응답: `{ "data": { "user": { "id": "...", "display_name": "..." }, "projects": [{ "id": "...", "project_key": "...", "name": "...", "role": "admin" }], "csrf_token": "..." } }`.
- 세션 쿠키 `feedback_hub_session`은 HttpOnly, SameSite=Lax, Path=/api/v1, 8시간이다. NODE_ENV=production에서는 Secure를 적용하고 로컬 HTTP 개발에서는 제외한다. DB에는 세션 토큰 SHA-256만 저장한다.
- 쿠키 인증의 상태 변경 요청에는 허용된 `Origin`과 위 응답의 `X-CSRF-Token`이 필요하다. 로그인은 기존 세션이 없는 요청이므로 Origin·JSON 본문을 검사한다.
- `POST /auth/logout`은 현재 세션을 폐기하고 `{ "data": { "logged_out": true } }`를 반환한다.
- 비활성 계정·만료·폐기 세션은 401, Origin/CSRF 오류와 프로젝트 접근 거부는 403이다. 로그인 실패는 계정과 IP 각각 15분에 20회까지 허용하고 하나라도 한도에 도달하면 429를 반환한다. 진행 중인 요청도 예약하고 성공한 계정의 실패 기록만 초기화한다.
- Bearer 헤더가 있으면 쿠키로 인증을 대체하지 않는다. 호스트 JWT는 항상 의뢰자로 처리하고 Hub 관리 API는 거부한다. 권한은 요청마다 DB 세션·프로젝트 멤버십으로 재검증한다.

최초 관리자는 프로젝트 루트에서 `pnpm admin:bootstrap <로그인 이름> "<표시 이름>"`으로 1회 생성한다. 비밀번호는 터미널에서 숨김 입력·확인하며 12~128자다. 공개 가입·기본 비밀번호·명령행 비밀번호 인수는 제공하지 않는다. 기존 로컬 계정이 있으면 CLI는 409에 해당하는 오류로 종료한다. 최초 BoilerOps 프로젝트와 관리자 멤버십·서버 환경 변수 참조를 함께 생성하며, 실제 BoilerOps 저장소를 변경하거나 서명 비밀값을 DB에 넣지 않는다.

`.env`에 사용자가 `ADMIN_ID`와 `ADMIN_PW`를 함께 설정한 경우에는 인수 없는 `pnpm admin:bootstrap`으로 동일한 1회 생성 절차를 실행한다. 같은 비밀번호 길이 검사와 Argon2id 저장·반복 생성 거부를 적용한다. 환경 값은 출력하지 않는다. 로그인 이름 인수를 명시한 기존 명령은 숨김 입력을 계속 사용한다. 서버 시작 시 자동 계정 생성이나 `.env` 변경에 따른 기존 계정 재설정은 하지 않는다.

## 공통 응답

- 성공: JSON `{ "data": ... }` (바이너리 다운로드·파일 전송 제외).
- 오류: `{ "error": { "code": "...", "message": "..." } }`.
- 상태: `400` 유효성, `401` 인증, `403` 권한, `404` 대상 없음, `409` 동시 변경, `413` 크기 초과, `415` 형식 오류, `429` 요청 제한, `500` 내부 오류, `503` DB 연결·잠금 대기 초과(`DB_UNAVAILABLE`, 잠시 후 재시도). 형식이 깨진 URL·유니코드·JSON은 `400`이다.
- 원격 오류 응답은 내부 파일 경로·서버 스택·토큰을 포함하지 않는다.
- `GET /feedback`은 기본 20건, `limit` 상한 100, 커서 또는 페이지 기반 일관된 페이징, 최신순.

## 엔드포인트

### 요청량 제한

- `RATE_LIMIT_IP_MAX=300`, `RATE_LIMIT_IP_WINDOW_SECONDS=60`: 접속 소켓 IP별 모든 `/api` 요청에 적용한다. 인증 전·본문 파싱 전에 검사하며 로그인·health·OPTIONS·실패 요청도 포함한다. 전달받은 `X-Forwarded-For`, `Forwarded`, `X-Real-IP`는 신뢰하지 않는다.
- `RATE_LIMIT_USER_MAX=120`, `RATE_LIMIT_USER_WINDOW_SECONDS=60`: 검증된 `project_id + user_id`에 적용한다. 피드백 ID 또는 프로젝트 키를 서버에서 실제 프로젝트로 확인한다. 쿠키·JWT 교체로 집계가 초기화되지 않는다. 인증된 업무 요청은 IP 한도와 사용자 한도를 모두 만족해야 한다.
- 프로젝트를 지정하지 않는 세션의 전체 목록·알림·계정 요청은 소속된 모든 프로젝트의 해당 사용자 집계에 포함한다. 프로젝트가 없는 계정은 별도 사용자 집계로 제한한다. 요청 본문·쿼리·헤더로 다른 프로젝트를 지정해 객체의 집계를 바꿀 수 없다. 로그인은 신원 확정 전이므로 IP 한도와 기존 로그인 시도 한도를 적용한다.
- 초과 시 `429 RATE_LIMITED`, 정수 초 단위 `Retry-After`, `Cache-Control: no-store`를 반환한다. 기존 로그인 실패 20회/15분 제한도 유지한다.
- 단일 API 프로세스의 첫 요청부터 계산하는 고정 시간창이다. 활성 집계는 최대 1,024개씩 보관하며 공간 부족 시 신규 집계도 429로 거부한다. 활성 키를 지워 우회를 허용하지 않는다. 프로세스 재시작 시 초기화되고 여러 프로세스 사이의 합산은 제공하지 않는다.
- 다섯 운영 환경 변수에는 기본 대체값이 없다. 누락·0·음수·비정수는 시작을 거부한다. `.env.example`은 사용자가 승인한 초기값이며, 통합 테스트는 별도 환경값을 주입한다.

| HTTP | API 경로 | 허용 대상 | 기능 |
|---|---|---|---|
| POST | `/auth/login` | Hub 로컬 계정 | 인증·세션 쿠키 설정 |
| POST | `/auth/logout` | Hub 로그인 | 세션 무효화 |
| GET | `/auth/me` | Hub 로그인 | 현재 사용자 및 프로젝트 역할 |
| GET | `/projects` | Hub 로그인 | 자신이 속한 프로젝트 |
| GET | `/projects/:key/members` | member/admin | @멘션·담당자 후보 목록 |
| GET | `/feedback` | requester / member / admin | 의뢰자는 본인 목록만, 멤버는 소속 프로젝트 |
| POST | `/feedback` | requester / member / admin | 신규 접수 |
| GET | `/feedback/:id` | 객체 권한 | 상세/공개 범위 필터 |
| PATCH | `/feedback/:id` | 해당 프로젝트 admin | 담당자·상태·version 갱신 |
| POST | `/feedback/:id/re-request` | 해당 의뢰자 | 완료/보류 건 재요청 |
| GET | `/feedback/:id/comments` | 객체 권한 | 공개·내부 댓글 필터 |
| POST | `/feedback/:id/comments` | 객체 권한 | 댓글 등록·멘션·알림 생성 |
| POST | `/feedback/:id/assets` | 객체 권한 | 이미지/일반 첨부 업로드 |
| POST | `/feedback/:id/snapshots` | 객체 권한 | DOM JSON·정적 HTML·캡처 등록 |
| GET | `/feedback/:id/assets/:assetId` | 객체 권한 | 권한 검사 후 파일 다운로드 |
| GET | `/feedback/:id/snapshots/:snapshotId` | 객체 권한 | DOM JSON / 이미지 / HTML 사본 조회 |
| GET | `/notifications` | 로그인/토큰 사용자 | 본인 알림 목록 |
| GET | `/notifications/unread-count` | 로그인/토큰 사용자 | 본인 미확인 수 |
| PATCH | `/notifications/:id/read` | 수신자 | 한 건 읽음 |
| PATCH | `/notifications/read-all` | 수신자 | 모두 읽음 |
| POST | `/feedback/:id/evidence` | member/admin | 개발 결과·증빙 등록 |
| GET | `/feedback/:id/evidence` | member/admin | 증빙 조회 |
| GET | `/feedback/:id/handoff.zip` | member/admin | ZIP 생성 후 전송 |

## JSON 요청 구조

### 프로젝트 통합 관리

`GET /projects`의 기존 멤버십 응답은 유지한다. `GET /projects?view=dashboard&q=<검색어>`는 Hub 세션이 속한 프로젝트만 반환한다. 목록에 `description`, `project_type`(`web`, `desktop`, `cli`, `ai`), `technology_stack`, `repository_url`, `workspaces`(`{computer, directory}` 배열), `ai_tools`, `profile_version`, `feedback_counts`, `latest_activity_at`이 추가된다. `feedback_counts`에 상태가 없으면 0건이다. `q`는 선택이며 키·이름 및 프로필에서 검색한다.

`POST /projects`는 기존 프로젝트 관리자만 호출한다. `project_key`, `name`, `project_type`이 필수이며 다른 프로필 항목은 선택이다. 등록 시 호출자가 새 프로젝트의 관리자가 된다. 키는 소문자 영숫자와 하이픈을 사용하고 중복은 409다. `PATCH /projects/:key`는 해당 프로젝트 관리자가 `expected_version`과 전체 프로필을 전송한다. 생략한 선택 필드는 빈 값으로 저장하고 기존 키는 유지한다. 프로필 버전 충돌은 409다. Git 주소는 인증정보 없는 HTTPS 및 Git SSH 주소를 허용한다. 개발 디렉터리는 표시용 절대 경로다.

### 개발 활동 수집

`GET /projects/:key/development-sessions`는 해당 프로젝트의 최근 세션 20개를 최신 순으로 반환한다. `POST /projects/:key/development-sessions`는 같은 프로젝트에 속한 Hub 계정의 세션과 CSRF를 사용한다. `tool`, `session_id`, `working_directory`, `activity_at`(UTC ISO 8601, 밀리초)과 확인된 경우에만 `model`을 보낸다. 미래 시각과 추가 필드는 거부한다. 동일 프로젝트·신고 계정·도구·세션 ID의 재전송은 같은 세션으로 처리하며 이전 시각으로 최근 기록을 되돌리지 않는다. 미확인 모델은 `null`이다. 프롬프트·응답·소스·토큰은 전송하지 않는다.

### POST `/feedback`

웹의 `context.path` 계약이 유지된다. 네이티브 프로그램은 `context: {"source":"native","app_version":"2.7.1","environment":{"os":"windows","architecture":"x86_64"}}`를 사용한다. `app_version`과 `os`는 필수이며 `architecture`, `runtime`은 선택이다. 오류 설명은 `content`에 전송한다. 네이티브 조회는 `context.source`와 `context.environment`를 포함하며, DOM·HTML·화면 경로는 생략할 수 있다.

```json
{
  "project_key": "boiler-ops-agent",
  "kind": "bug",
  "title": "계기판 표시 오류",
  "content": "문제가 발생한 경로와 재현 절차",
  "context": {
    "path": "/dashboard",
    "screen_id": "monitor",
    "app_version": "0.1.0",
    "viewport": { "width": 1366, "height": 768 },
    "scroll": { "x": 0, "y": 0 }
  },
  "client_submission_id": "<uuid>"
}
```

접수 순서는 **POST `/feedback` → 반환받은 `feedback.id` → POST `/feedback/:id/assets` 및 `/snapshots`**로 고정한다. 화면 수집은 제출 전에 브라우저에서 준비하고, 접수 실패 시 제출하지 않는다. 첨부 전송만 실패하면 피드백은 보존하고 UI에 부분 완료로 표시한 뒤 해당 파일만 재시도한다. `client_submission_id`는 동일 사용자/프로젝트 내 접수 중복 방지 키이며, 같은 키 재요청 시 기존 피드백 ID를 돌려준다. 새로운 피드백을 만들지 않는다.

### GET `/feedback` 및 `/feedback/:id`

- 목록 필터: `project_key`, `status`, `kind`, `assignee_id`(사용자 UUID 또는 `unassigned`), `q`(제목/본문의 리터럴 부분 검색).
- `page`는 1부터 시작하며 기본 1, `limit`은 기본 20·최대 100이다. `created_at DESC, id DESC`로 정렬한다.
- 목록 응답은 `{ "data": { "items": [], "page": 1, "limit": 20, "total": 0 } }`이다. 모든 필터·총계·상세에 동일한 객체 권한을 적용한다.
- 상세 응답은 `{ "data": <feedback> }`이며 프로젝트 키·요청자/담당자 표시명과 허용된 context 필드를 포함한다. 접근 범위 밖 ID는 없는 ID와 동일하게 404로 처리한다.
- 생성 시 `requester_id`, `status`, `assignee_id`, `version`은 요청값으로 결정하지 않는다. 서버 인증 사용자·`received`·미배정·버전 1로 생성한다.
- context는 pathname·screen_id·app_version·viewport·scroll·서버가 확인한 브라우저 정보만 저장한다. 경로의 query/hash와 임의 환경 필드는 제외하며 절대 URL·외부 경로는 거부한다.
- 동일 제출의 최초 생성은 201, 중복 키의 기존 레코드 반환은 200이다. 중복 요청은 생성 이벤트를 추가하지 않는다.

### PATCH `/feedback/:id`

```json
{
  "expected_version": 3,
  "status": "progress",
  "assignee_id": "<member-uuid>"
}
```

- `expected_version` 불일치 시 `409`.
- `assignee_id`는 같은 프로젝트의 member/admin만 가능; `null`은 미배정.
- 담당자/상태 변경은 이벤트에 기록. 의뢰자는 호출 불가.
- 상태·담당자 중 하나 이상을 지정한다. 실제 변경이 없으면 버전·이벤트를 늘리지 않는다. 실제 변경은 한 트랜잭션에서 버전을 1 증가시키고 변경별 이벤트를 저장한다.
- 관리자 PATCH로 `re_requested`를 지정할 수 없다. 재요청은 전용 API의 범위이며 관리자는 재요청 상태를 `review`로 전환한다.

### 상태 전이와 POST `/feedback/:id/re-request`

| 현재 상태 | 관리자 PATCH에서 허용하는 다음 상태 |
|---|---|
| received | review, hold |
| review | progress, hold |
| progress | done, hold |
| done | 없음 |
| hold | review |
| re_requested | review |

같은 상태의 재저장·담당자만 변경은 기존 규칙을 따른다. 허용하지 않은 전이는 400이며 과거 처리 이력을 다시 쓰지 않는다.

- 작성자 본인은 done/hold에서 `POST /feedback/:id/re-request` JSON `{ "expected_version": 4, "content": "남은 문제 (선택)" }`를 보낼 수 있다. 외부 JWT뿐 아니라 본인 피드백을 작성한 Hub 계정에도 같은 소유권·세션 CSRF 검사를 적용한다.
- 현재 version 불일치 409, 본인이 아닌 프로젝트 구성원 403, 객체 범위 밖 요청자 404다. 성공은 200이며 상태 re_requested·version +1인 피드백을 반환한다.
- 원문·기존 댓글·자료·수정 증빙·담당자를 유지하고 재요청 이력을 추가한다. content가 있으면 공개 댓글을 생성해 관련 알림에서 해당 위치로 이동한다.
- 담당자 또는 미배정 프로젝트 관리자에게 자기 알림을 제외하고 전달한다. 상태·새 댓글·이력·알림이 한 트랜잭션이며 실패 시 모두 롤백한다.

### 화면 자료·이미지 전송

접수 성공으로 받은 피드백 ID에만 전송한다. 각 요청에서도 인증·객체/프로젝트 권한을 다시 검사한다.

- `POST /feedback/:id/assets?filename=<표시명>&kind=attachment&visibility=public`: 원시 이미지 바이트, 실제 MIME의 `Content-Type`, `X-Feedback-Reviewed: true`가 필요하다. 기본 kind/visibility는 attachment/public이다. member/admin은 before/after와 internal도 지정할 수 있으며 요청자는 공개 attachment만 가능하다.
- PNG/JPEG/WebP의 시그니처·구조/경계·화소 한도(16,777,216)·크기를 검사하고 EXIF/XMP 등 부가 메타데이터를 제거한다. 입력 검토는 자동 개인정보 식별의 보장이 아니며 사용자의 시각 검토/마스킹을 함께 요구한다. 모든 손상 형식의 전체 디코딩을 보장하는 서버 코덱은 아니다.
- 저장 파일의 UUID·정규화된 바이트 크기·SHA-256·MIME만 DB 메타데이터와 연결하며 object_key/서버 경로는 응답에 포함하지 않는다. 동일 피드백·내용 해시·형식·kind/visibility의 재전송은 기존 파일을 검증하고 200으로 반환한다. 새 파일은 201이다.
- `POST /feedback/:id/snapshots`: JSON `{ "reviewed": true, "dom": <rrweb-document>, "image_asset_id": "<공개 이미지 UUID>", "target": { "selector_hint": "p:nth-of-type(1)", "rect": { "x": 0, "y": 0, "width": 100, "height": 50 } }, "capture_status": "partial" }`. DOM 또는 이미지 중 실제 자료가 하나 이상 필요하며 target은 선택이다.
- DOM은 서버에서도 허용된 정적 노드/속성만 재구성한다. 민감/숨김 영역·입력·스크립트·이벤트·폼·URL/외부 자원을 제거하고 제한된 HTML/CSP를 서버에서 생성한다. 원시 HTML 업로드를 실행/열람 사본으로 신뢰하지 않는다. 같은 자료·대상 재시도는 기존 snapshot ID를 반환한다.
- DOM 기반 화면 재구성은 항상 partial로 표시한다. 직접 이미지만 있는 경우 구조 자료 누락을 설명한다. 원본의 JS·서버·차트·WebGL 동작이 복구된다고 표시하지 않는다.
- `GET /feedback/:id` 상세는 `assets`(허용 공개 범위 메타데이터)·`snapshots`(수집 상태/설명/대상/형식 유무)를 추가로 반환한다. 목록에는 대형 파일 내용을 포함하지 않는다.
- `GET /feedback/:id/assets/:assetId`, `GET /feedback/:id/snapshots/:snapshotId?format=dom|html|image`: 권한 및 파일 경로·크기·SHA-256 검증 후 전송한다. 오류/변조는 다운로드 성공으로 처리하지 않는다. HTML은 다운로드 응답이며 Admin은 sandbox="" iframe과 no-referrer로 열람한다. 공개 DOM/HTML만 snapshot에 연결하며 내부 첨부는 요청자 상세와 다운로드에서 제외한다.
- 모든 증거 파일(서버 생성 DOM/HTML 포함)은 피드백당 총 10개·30 MiB 한도를 공유한다. 이미지 10 MiB, DOM JSON/생성 HTML 각각 5 MiB다. 새 파일은 비공개 배타 생성 후 DB 메타데이터가 커밋된 경우에만 API로 접근 가능하다.
- `PROJECT_STORAGE_LIMIT_BYTES=2147483648`은 프로젝트당 2 GiB의 논리적 저장량 한도다. 공개/내부 이미지·첨부·DOM JSON·생성 HTML의 실제 저장 바이트와 피드백 `content`·모든 댓글 `content`의 UTF-8 바이트를 합산한다. DB 인덱스·임시 ZIP·제목/환경 메타데이터·별도 증빙 설명 필드는 포함하지 않는다. 재요청으로 생성되는 댓글도 같은 한도를 적용한다.
- 파일 업로드·피드백 접수·댓글/재요청 본문 저장은 같은 프로젝트의 DB 트랜잭션 잠금을 사용한다. 초과 시 `413 PROJECT_STORAGE_LIMIT`이며 새 데이터는 롤백한다. 기존 자료의 조회·다운로드·동일 키/내용 재시도는 유지한다. 기존 사용량이 새 한도보다 높아도 기존 자료를 삭제하지 않는다.
- DB 처리 중 실패하면 이 요청이 새로 만든 파일만 정리한다. COMMIT 결과가 불확실하면 파일을 보존하고 진단을 남긴다. 기존 파일·데이터 삭제나 자동 만료 정리는 수행하지 않는다.

### POST `/feedback/:id/comments`

```json
{
  "content": "@김개발 검색 조건 확인 부탁드립니다.",
  "visibility": "public",
  "mentioned_user_ids": ["<hub-user-uuid>"],
  "client_submission_id": "<uuid>"
}
```

- 텍스트 `@이름`만 파싱해 신뢰하지 않는다. `mentioned_user_ids`가 실제 멤버인지 서버 검사.
- 의뢰자의 `visibility=internal` 요청 거부.
- 댓글 작성과 알림 저장을 한 트랜잭션으로 수행.

### GET `/feedback/:id/comments` 및 댓글 상세 규칙

- `{ "data": { "items": [], "events": [], "page": 1, "limit": 50, "total": 0 } }`를 반환한다. 기본 limit 50·최대 100, page 생략 시 최신 페이지다. 댓글은 작성 시각·ID 기준 오름차순이며 시스템 이력은 별도 events 배열이다.
- 의뢰자는 본인의 공개 댓글만, 프로젝트 구성원은 공개/내부 댓글을 읽는다. 요청자의 items·total에는 내부 메모를 포함하지 않으며 내부 증빙/내보내기 이벤트도 제외한다. 프로젝트/객체 접근 권한을 매번 검사한다.
- 댓글의 author_id는 서버 인증 사용자다. author_kind는 피드백 작성자 ID와 댓글 작성자 ID에 따른 의뢰자/내부 참여자 구분이며 담당자 변경으로 과거 작성자 ID를 덮어쓰지 않는다.
- mentioned_user_ids는 최대 20개 UUID이며 중복 ID는 하나로 저장한다. 실제 같은 프로젝트 구성원만 허용하고, 의뢰자는 공개 대화에 노출된 참여자/멘션 대상 또는 현재 담당자만 선택할 수 있다. 요청자에게 전체 구성원 목록을 제공하지 않는다.
- 공개/내부 댓글·멘션·수신자별 알림을 한 트랜잭션으로 저장한다.
- 알림 이동에는 `focus_comment_id=<UUID>`를 사용할 수 있다. 권한 있는 댓글의 실제 페이지를 계산하며 내부/타 피드백 댓글은 요청자에게 노출하지 않는다.
- `client_submission_id`는 작성 시 생성해 같은 피드백·작성자·본문의 재시도에 재사용하는 UUID다. 최초 201, 같은 본문/공개 범위/멘션 ID 집합의 재시도는 기존 댓글을 200으로 반환한다. 순서·중복을 정규화한 멘션을 비교한다. 같은 키의 다른 내용은 `409 IDEMPOTENCY_CONFLICT`다.
- DB 유일 인덱스와 피드백 행 잠금으로 동시 요청도 댓글·멘션·수신자별 알림 한 번으로 수렴한다. 알림 실패 시 재시도 ID까지 롤백한다. 키는 작성자·피드백별이며 기존 객체 접근 검사를 생략하지 않는다.
- Admin/Widget은 응답 유실 후 같은 내용을 다시 보낼 때 키를 유지한다. 성공하거나 내용/공개 범위/멘션/피드백이 바뀌면 다음 작성용 키를 만든다. 페이지 재로드·위젯 파괴 후에는 메모리 키가 유지되지 않는다. 재로드 뒤에는 기존 대화를 먼저 확인한다.
- 기존 호출과 재요청의 서버 생성 댓글은 키 누락을 허용한다. 이 경우 중복 방지를 보장하지 않는다. 새 Admin/Widget은 항상 키를 보낸다. 명시한 잘못된 키를 조용히 무시하지 않고 400으로 거부한다.

### POST `/feedback/:id/evidence`

```json
{
  "before_asset_id": null,
  "after_asset_id": null,
  "commit_hash": null,
  "root_cause": "확인한 원인 또는 확인 불가 사유",
  "change_summary": "실제 변경 사항",
  "verification": "실행한 테스트 및 결과",
  "requester_reply_draft": "답변 초안"
}
```

증빙 자료는 공개 댓글과 구분한다. 실제 코드 수정/커밋 실행은 API의 책임이 아니다.

- GET/POST는 Hub 세션의 같은 프로젝트 member/admin만 허용한다. 요청자 JWT는 403, 범위 밖 객체는 404다. 기존 Origin/CSRF 검사를 유지한다.
- 원인·변경 내용·실제 검증 기록은 각각 1~10,000자 필수다. 선택 커밋 SHA는 7~64자리 16진수, 커밋 설명 2,000자, 답변 초안 10,000자 이하다. 기록된 명령·커밋은 사용자의 수동 보고이며 서버가 실행하거나 성공 여부를 인증하지 않는다.
- 전후 이미지 ID는 같은 피드백의 PNG/JPEG/WebP이며 등록 직전에 저장 크기·SHA-256을 재검증한다. 공개/내부 이미지 모두 참조할 수 있다. 수정 기록과 evidence_added 이벤트를 함께 저장하고 기존 본문·댓글·상태/version은 변경하지 않는다.
- Admin의 새 이미지 공개 범위 기본값은 내부다. 이미지 디코딩·메타데이터 제거·드래그 마스킹과 최종 확인 후에만 전송한다. 공개를 명시하면 요청자 상세와 ZIP에도 포함된다.
- 첨부 업로드와 수정 기록은 별도 요청이다. 뒤 단계 실패 시 앞서 저장된 첨부를 보존한다. 자동 재전송하지 않으며 먼저 기존 자료/기록을 확인한다. 답변 초안은 공개 댓글로 자동 발송하지 않는다.

### GET `/feedback/:id/handoff.zip`

같은 프로젝트의 Hub 세션 member/admin만 사용할 수 있다. 공개 자료만 내보내며 상세 형식은 [ZIP 계약](handoff-zip.md)을 따른다. 무결성·마스킹 확인 불가 409, ZIP 크기 초과 413을 반환한다. 성공 응답은 application/zip과 X-Content-SHA256이며 Admin은 받은 바이트의 SHA-256이 일치해야 다운로드한다. 이 해시는 파일 무결성 확인이며 발급 서버의 신뢰를 별도로 인증하지 않는다.

## 데이터·업로드 한도(초기 개발 기본값)

- 제목 1~160자, 본문 1~10,000자, 댓글 1~5,000자.
- 이미지 PNG/JPEG/WebP 1개당 10 MiB, 피드백당 이미지/첨부 합계 10개, 전체 30 MiB.
- DOM JSON 1개당 5 MiB, HTML 사본 1개당 5 MiB. 초과 시 캡처 실패로 알리고 텍스트 접수는 허용.
- 원본 파일명·MIME 전송값은 신뢰하지 않으며 MIME·시그니처 검사를 수행.
- 배포 환경 성능 수치는 미측정. 한도는 구현 후 실제 E2E에서 검증한다.

## 알림 규칙

- `mention` 우선, 다음 `reply`, 마지막 `comment`.
- 자기 자신에게 보내지 않음. 동일 `recipient_id + comment_id` 알림 최대 1건.
- 담당자 지정은 `assigned`, 재요청은 `re_requested` 이벤트.
- 내부 댓글/첨부가 수신자 권한을 넘어서면 알림을 생성하지 않음.
- 알림 클릭 시 `feedback_id`와 필요하면 `comment_id`로 해당 댓글 위치 이동.

### 알림 조회·읽음 응답

- `GET /notifications?filter=all|assigned|mentions|unread&page=1&limit=20`: `{ "data": { "items": [], "page": 1, "limit": 20, "total": 0 } }`. limit 최대 100, 최신순이다. assigned는 담당자 지정/담당 댓글/재요청 알림을 묶는다.
- 항목은 id/type/feedback_id/comment_id/project_key/feedback_title/actor_name/comment_preview/read_at/created_at만 포함한다. 요청자가 내부 알림/본문을 받거나 다른 수신자를 query로 선택할 수 없다.
- `GET /notifications/unread-count`는 `{ "data": { "count": 0 } }`. 로그인·프로젝트·공개 범위를 다시 검사한다.
- `PATCH /notifications/:id/read`는 본인 범위의 알림만 읽음 처리하고 반복 호출해도 같은 read_at을 유지한다. 범위 밖 ID는 404다. `PATCH /notifications/read-all`은 본인에게 허용된 범위만 처리하고 updated 개수를 반환한다.
- Hub 세션에는 기존 Origin/CSRF 검사를 적용한다. JWT는 항상 요청자 범위이며, 같은 사용자 ID에 Hub 계정이 연결돼 있어도 내부 알림을 읽지 못한다.
- 알림 INSERT 실패 시 원인 댓글/멘션·담당자/version·시스템 이벤트도 롤백한다. 담당자 지정은 실제 변경일 때만 생성한다. 목록 갱신은 REST의 화면 진입/벨 클릭/수동 새로고침/읽음 처리에 한정한다.

## 접수 및 구성원 변경

- `POST /projects/:key/members`는 프로젝트 관리자 세션과 Origin, CSRF를 요구한다. 기존 로컬 계정은 login_name만 보낸다. 새 계정은 display_name과 12~128자 password를 함께 보낸다. 서버가 Argon2id로 해시하며 역할은 member로 고정한다. 성공 201, 중복·없는 기존 계정·비활성 계정 409, 역할 지정 등 허용하지 않는 입력 400이다.
- 접수 시 같은 제출 ID로 정제된 접수 내용이 달라지면 409 IDEMPOTENCY_CONFLICT를 반환한다. [비교 범위](../decisions/0004-feedback-concurrency.md)를 참고한다.
- 허용한 Origin에서는 요청 한도 초과 시 429 본문과 Retry-After를 읽을 수 있다. 지원하지 않는 문자셋은 415, 인증을 통과한 미등록 경로는 404다.

## 프록시 경유 요청량

기본값에서는 API가 보는 루프백 소켓 하나에 프록시 사용자들의 요청이 합산된다. 로그인 IP 한도와 일반 IP 한도 모두 공유된다. X-Forwarded-For, Forwarded, X-Real-IP는 신뢰하지 않는다.

클라이언트별 분리가 필요하면 서버 전용 환경 변수 FEEDBACK_PROXY_SECRET을 API와 로컬 프록시에만 같은 충분히 긴 무작위 값으로 설정한다(최소 32자). 프록시는 수신한 X-Feedback-Client-IP와 X-Feedback-Proxy-Key를 반드시 제거하고 직접 확인한 접속 IP와 서버 키로 덮어쓴다. 브라우저로 키를 보내거나 헤더를 기록하지 않는다. API는 루프백에서 온 요청의 키와 IP가 모두 유효한 경우에만 해당 IP를 사용한다. 그 외에는 소켓 기준으로 집계한다. 현재 프록시 설정과 외부 서비스는 변경하지 않았다.
