# 데이터 모델·신원·권한 설계

## 인증 모델

### Hub 내부 관리자/담당자

- 로컬 자격 증명 테이블 `local_credentials`를 둔다. 비밀번호는 Argon2id 해시만 저장한다.
- 가입 화면은 두지 않는다. 최초 관리자 CLI 부트스트랩, 이후 Admin이 프로젝트 구성원을 등록한다.
- 로그인 성공 시 무작위 세션 토큰을 발급하고 브라우저에는 HttpOnly 쿠키, DB에는 SHA-256 해시만 저장한다.
- 세션 만료·로그아웃·비활성 계정 처리. 상태 변경 API는 프로젝트 멤버십 재검증.
- `SameSite=Lax`와 세션 상태 변경 요청 시 CSRF 방어(Origin 검증 및 CSRF 토큰)를 적용. 로컬 HTTP에서 Secure 옵션 예외를 명확히 구분한다.

### 외부 서비스 사용자

- 신원 키: `user_identities(provider, external_subject)` 복합 유일 제약.
- 첫 연동 provider 키: `boiler-ops-agent`, token `iss=boiler-ops-agent`, `aud=feedback-hub`, `project_key=boiler-ops-agent`.
- 토큰 최소 클레임: `iss`, `aud`, `sub`, `iat`, `exp`, `project_key`. `exp-iat <= 300초`.
- Hub `project_integrations`의 issuer, audience, 비밀키 참조와 대조. 실제 비밀키는 Hub 환경 변수에만 보관.
- JWT `role`, `display_name` 등 브라우저 전달 정보를 Hub 관리 권한의 근거로 쓰지 않는다.
- 동일 `sub`라도 provider가 다르면 사용자 ID를 공유하지 않는다.
- 기본 의뢰자 권한은 자신이 작성한 피드백·공개 댓글/첨부 조회·공개 댓글 작성·재요청만 허용.
- 인증·권한 없는 요청은 상태 코드 401/403으로 구분하고 객체 존재 여부가 노출되지 않게 한다.

## 브라우저 공개 환경 변수와 서버 비밀

- `.gitignore`는 Git 추적 경계이며 빌드 결과의 비밀 보호를 보장하지 않는다. Vite의 `VITE_` 값은 브라우저 공개 대상으로 취급한다. [공식 환경 변수 안내](https://vite.dev/guide/env-and-mode#env-variables)
- `VITE_FEEDBACK_API_BASE_URL` 및 공개 프로젝트 식별 키에는 자격 증명·서명 비밀·DB 접속 비밀번호를 넣지 않는다. 공개 프로젝트 키는 인증 수단이 아니다.
- `ADMIN_PW`, `DATABASE_URL`, `FEEDBACK_INTEGRATION_SECRET_*`는 Node 서버·관리자 CLI에서만 사용한다. `VITE_` 접두사 추가, 브라우저 코드 import, `define`을 통한 `process.env` 전체 삽입을 하지 않는다.
- `.env.example`는 `.gitignore`의 제외 예외인 공유 템플릿이므로 실제 비밀번호·서명 키 대신 자리표시자만 둔다.
- `test:client-env`는 가짜 서버 값의 미포함과 공개 API URL의 포함을 함께 확인한다. 실제 비밀값 및 과거 배포 자산을 대조한 보안 감사로 확대 해석하지 않는다.

## 프로젝트 권한 매트릭스

| 동작 | 의뢰자 | member | admin |
|---|---|---|---|
| 피드백 생성 | 자신의 토큰 프로젝트 | 소속 프로젝트 | 소속 프로젝트 |
| 본인 피드백 공개 상세·답변 | 가능 | 가능 | 가능 |
| 프로젝트 전체 피드백 목록 | 불가 | 가능 | 가능 |
| 내부 메모 읽기·작성 | 불가 | 가능 | 가능 |
| 담당자 지정·상태 변경 | 불가 | 불가 | 가능 |
| 프로젝트 구성원 관리 | 불가 | 불가 | 가능 |
| 프로젝트 검색·프로필·개발 활동 조회 | 불가 | 소속 프로젝트 | 소속 프로젝트 |
| 프로젝트 등록·프로필 변경 | 불가 | 불가 | 등록은 기존 관리자, 변경은 해당 프로젝트 관리자 |
| 개발 세션 메타데이터 등록 | 불가 | 소속 프로젝트 | 소속 프로젝트 |
| 이미지/DOM 및 공개 첨부 | 본인 피드백만 | 소속 프로젝트 | 소속 프로젝트 |
| 내부 첨부·개발 증빙·ZIP | 불가 | 소속 프로젝트 | 소속 프로젝트 |
| 재요청 | 본인 `done/hold` 피드백만 | 불가 | 불가 |
| 자신의 알림 | 가능 | 가능 | 가능 |

- `assignee`는 멤버십 역할이 아니라 피드백별 담당자 관계다.
- 요청자 피드백의 내부 메모·내부 첨부·알림은 공개 응답에서 제거한다.
- 파일을 다운로드할 때마다 해당 피드백의 프로젝트와 공개 범위를 확인한다.

## 데이터 참조 및 무결성

- 초기 스키마: `apps/api/sql/001_init.sql`, `002_feedback_workflow.sql`.
- 신원/로그인/정적 HTML 필드: `003_architecture.sql`.
- 현재 `users.external_subject`는 기존 스타터와의 호환을 위해 유지하지만, 새 조회·매핑은 반드시 `user_identities(provider, external_subject)`를 사용한다. 새 사용자 생성 시 legacy `users.external_subject`에는 `provider:subject` 형식의 고유한 보조 문자열을 기록한다. 해당 값으로 인증을 처리하지 않는다.
- `feedback.assignee_id`는 같은 프로젝트의 `project_members`에 등록된 사용자만 허용한다.
- `feedback.version`을 갱신 조건에 사용해 동시 수정 충돌을 HTTP 409로 반환한다.
- `feedback_assets`의 `comment_id`, `feedback_evidence`의 before/after asset은 같은 피드백에 속해야 하며 서비스 레이어에서 검증한다.
- `notifications(recipient_id,comment_id)` 유일성으로 동일 댓글 중복을 방지한다. 우선순위: mention > reply > comment.
- 댓글 본문과 멘션 ID 배열은 분리 저장한다. 멘션 권한·사용자 존재 검사.
- 파일의 실제 경로는 API 응답에 직접 노출하지 않는다. 다운로드는 서명 URL이 아니라 인증된 API를 통한다.

## DB 트랜잭션 경계

- 댓글 등록: 객체 권한·피드백 행 잠금 → 재시도 키 확인 → 멘션 검증·프로젝트 저장량 검사 → 댓글/멘션 INSERT → 수신자 계산 → 알림 INSERT → COMMIT. 동일 키/내용은 기존 댓글 반환, 내용 변경은 409, 알림 실패는 키까지 롤백한다.
- 상태 변경: 대상 피드백 UPDATE 버전 비교 → 이벤트 INSERT → 필요 시 알림 INSERT → COMMIT.
- 담당자 변경: 소속 여부 확인 → 담당자 갱신 → 이벤트/알림 INSERT → COMMIT.
- 재요청: 소유자/현재 상태 검증 → 상태 변경 → 이벤트/담당자 알림 INSERT → COMMIT.

## 상태 정의

- `received`: 제출 완료
- `review`: 관리자 검토 중
- `progress`: 담당자 작업 중
- `done`: 반영 완료
- `hold`: 보류
- `re_requested`: 의뢰자의 완료/보류 건 재검토 요청

변경 전후 상태, 변경자 ID, 발생 시각, 변경 사유를 이벤트에 저장한다. 임의 삭제로 이력을 소실시키지 않는다.
