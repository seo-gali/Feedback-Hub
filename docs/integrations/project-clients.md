# 프로젝트 클라이언트 연동

기존 Hub 관리 DB에 `005_project_integration.sql`까지 적용한다. 새 프로젝트에는 기존 Hub 멤버십을 사용한다. DB 실행 역할을 마이그레이션 후 처음 생성하는 환경에서는 기존 역할 설정에 더해 아래 SQL을 관리 계정으로 적용한다. 기존 실행 역할이 있다면 마이그레이션이 추가 권한도 적용한다.

```sql
GRANT EXECUTE ON FUNCTION public.register_project(UUID,TEXT,JSONB) TO feedback_hub_runtime;
GRANT UPDATE (name,description,project_type,technology_stack,repository_url,workspaces,ai_tools,profile_version)
  ON public.projects TO feedback_hub_runtime;
GRANT SELECT, INSERT ON public.development_sessions TO feedback_hub_runtime;
GRANT UPDATE (model,working_directory,activity_at) ON public.development_sessions TO feedback_hub_runtime;
```

## 웹 프로젝트에 위젯 추가

1. Hub에서 `pnpm skill:install "<프로젝트 경로>"`를 실행한다. 최신 위젯을 빌드해 해시, SRI와 함께 대상의 `.claude/skills/connect-feedback-hub`에 넣는다.
2. 대상 프로젝트의 Claude Code에서 `/connect-feedback-hub`를 실행한다. 절차는 [스킬 문서](../../skills/connect-feedback-hub/SKILL.md)를 따른다.

스킬이 부르는 `pnpm project:connect <키> "<이름>" "<경로>"`는 관리 연결로 프로젝트와 `project_integrations` 행을 등록하고 양쪽 `.env`에 공유 비밀값을 쓴다. 운영 DB를 바꾸므로 승인 후 실행하고, 끝나면 API를 다시 시작한다.

## Codex 개발 세션 연결

Hub Admin에서 대상 프로젝트를 등록하거나 키를 확인한다. 현재 셸에 `FEEDBACK_ACTIVITY_API_ORIGIN`, `FEEDBACK_ACTIVITY_ADMIN_ORIGIN`, `FEEDBACK_ACTIVITY_LOGIN_NAME`, `FEEDBACK_ACTIVITY_PASSWORD`를 설정한다. 계정은 대상 프로젝트의 구성원이어야 하며 Admin 출처는 API의 `API_ALLOWED_ORIGINS`에 있어야 한다. 원격 출처는 HTTPS를 사용한다.

```powershell
node scripts/link-codex-session.mjs '<프로젝트 키>' '<직접 선택한 Codex 세션 JSONL 전체 경로>'
```

스크립트는 선택한 파일 첫 줄의 `session_meta`만 사용한다. 세션 ID는 해당 기록 파일의 고유 ID를, 활동 시각은 기록에 있는 세션 시작 시각을 사용한다. `model`이 직접 기록된 경우에만 모델명을 보내며 `model_provider`로 모델을 추측하지 않는다. API에는 도구명, 세션 ID, 작업 디렉터리, 시각, 명시적인 모델명만 전송한다. 같은 파일은 프로젝트에 다시 연결할 수 있다. Admin의 프로젝트 화면을 새로고침해 최근 활동을 확인한다.

## 네이티브 프로그램 피드백

기존 외부 인증 계약에 맞춰 Hub 관리 DB의 `project_integrations`에 해당 프로젝트의 발급자·대상·서버 환경 변수 이름을 등록한다. 첫 연동에 설정된 웹 발급자의 권한을 다른 프로젝트로 공유하지 않는다. 신뢰할 수 있는 기존 인증 백엔드가 사용자 인증 뒤 `iss`, `aud`, `sub`, `iat`, `exp`, `project_key`를 담은 최대 5분짜리 HS256 JWT를 발급한다. 앱에는 단기 토큰만 동적으로 전달한다. 서명 키는 발급자와 Hub 서버 환경에 보관한다. `Authorization: Bearer <단기 JWT>`를 공통 요청에 넣는다.

1. `POST /api/v1/feedback`에 프로젝트 키, `kind`, 제목, 검토한 오류 설명 `content`, 제출 UUID, 네이티브 `context`를 보낸다. 응답 `data.id`를 보관한다. 같은 접수를 재시도할 때는 같은 제출 UUID를 사용한다.
2. 이미지 또는 UTF-8 텍스트를 검토·마스킹한 뒤 `POST /api/v1/feedback/{id}/assets?filename=<URL 인코딩한 이름>`에 바이트로 전송한다. `X-Feedback-Reviewed: true`와 실제 `Content-Type`을 사용한다. PNG·JPEG·WebP는 10 MiB 이하, 네이티브 일반 텍스트(`text/plain`)는 1 MiB 이하다. 요청자는 공개 첨부만 올린다. 텍스트 첨부에는 민감정보를 제거한 오류 발췌만 포함한다.
3. 스크린샷을 화면 증거로 지정하려면 이미지 첨부의 ID를 `POST /api/v1/feedback/{id}/snapshots`에 `{"reviewed":true,"image_asset_id":"<이미지 첨부 ID>"}`로 보낸다. HTML과 DOM은 생략한다. 첨부가 실패하면 해당 피드백 ID에 대해 첨부만 재시도한다.
4. Admin에서 같은 프로젝트의 웹·네이티브 피드백을 기존 보드에서 확인한다. 댓글·멘션·알림·담당자·상태·ZIP의 프로젝트 권한을 그대로 적용한다.

### Rust 호출 예제

[Rust 소스](../examples/native-feedback.rs)는 표준 라이브러리로 요청을 구성해 설치된 curl의 HTTP/TLS 전송을 사용한다. 토큰은 curl의 표준 입력으로 전달하며 명령행·출력에 넣지 않는다. 실행 전에 Rust와 curl의 출처·버전·해시를 확인한다. 현재 셸에 `HUB_NATIVE_API_ORIGIN`, `HUB_NATIVE_CURL`(검증한 curl 전체 경로), `HUB_NATIVE_PROJECT_KEY`, `HUB_NATIVE_SUBMISSION_ID`, `HUB_NATIVE_TITLE`, `HUB_NATIVE_APP_VERSION`, `HUB_NATIVE_ERROR`, `HUB_NATIVE_BEARER_TOKEN`을 설정한다. 예제는 접수 상태를 출력한다. 앱에서 첨부를 이어서 전송할 때는 응답 JSON의 `data.id`를 사용한다.

```powershell
rustc --edition=2024 docs/examples/native-feedback.rs -o .local/native-feedback.exe
& .local/native-feedback.exe
```
