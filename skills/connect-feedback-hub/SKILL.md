---
name: connect-feedback-hub
description: 현재 프로젝트에 Feedback Hub 피드백 위젯을 연동하거나 최신 위젯으로 교체한다. "피드백 보드 붙여줘", "피드백 연동", "피드백 위젯 업데이트", /connect-feedback-hub 요청에 사용한다.
---

# Feedback Hub 연동

사용자가 이 프로젝트 화면에서 피드백을 보내고, 관리자는 Hub 보드에서 처리하게 만든다. 이 폴더는 Hub에서 `pnpm skill:install`로 설치한다. `hub.json`에 Hub 경로(`hub`), SDK 파일명(`sdk`), SHA-256(`sha256`), SRI(`integrity`)가 있다.

```text
브라우저 위젯 ─ GET /api/feedback-token ─→ 이 프로젝트 서버 (로그인 확인, 5분 토큰 발급)
             └ /feedback-api/v1/* ──────→ 이 프로젝트 서버 ─→ Hub API
```

## 지킬 것

- 이 프로젝트의 지침 파일과 인증 코드를 먼저 읽는다. 지침이 이 문서보다 우선한다.
- 비밀값은 서버 환경 변수로만 쓴다. 화면 코드, 로그, 커밋, 답변에 넣지 않는다.
- 사용자 ID는 서버 세션에서만 얻는다. 브라우저가 보낸 ID로 토큰을 만들지 않는다. 이름, 메일 주소는 보내지 않는다.
- 새 의존성, CORS 허용, CSP 완화 없이 같은 출처로 연결한다.
- `assets/`의 SDK 파일은 수정하지 않는다. 복사 직전에 SHA-256을 `hub.json`과 비교하고 다르면 중단한다.

이미 `feedback-token` 경로나 `FeedbackHub` 로더가 있으면 새로 연동하지 않고 [위젯 교체](#위젯-교체)만 한다.

## 새로 연동

1. **구조 파악.** 서버 프레임워크, 로그인한 사용자를 얻는 함수, 로그인 후 화면 진입점, 로그아웃 지점, 화면 전환 지점, CSP, `.env`를 읽는 방식을 찾는다. 서버나 로그인이 없으면 멈추고 사용자에게 알린다.
2. **Hub 등록.** Hub의 DB와 두 프로젝트의 `.env`를 바꾸므로 실행 전에 사용자 승인을 받는다. `.env`가 Git에서 제외되지 않으면 명령이 거부한다.

   ```bash
   pnpm --dir "<hub.json의 hub>" project:connect <프로젝트 키> "<표시 이름>" "<이 프로젝트 절대 경로>"
   ```

   프로젝트와 연동 인증을 등록하고, 이 프로젝트 `.env`에 `FEEDBACK_HUB_URL`, `FEEDBACK_HUB_PROJECT`, `FEEDBACK_HUB_SECRET`을 쓴다. 비밀값은 출력하지 않는다. 다시 실행해도 기존 값을 유지한다. 끝나면 Hub API를 다시 시작해야 새 비밀값을 읽는다. `.env.example`에는 이름만 추가한다.
3. **서버 경로 두 개.** 서버 언어에 맞는 파일 하나를 서버 코드 옆에 복사하고 아래처럼 연결한다. 다른 언어는 같은 계약으로 구현한다.
4. **위젯.** `assets/feedback-widget.js`와 `hub.json`의 `sdk` 파일을 화면 코드의 같은 폴더에 복사한다. TypeScript면 `feedback-widget.d.ts`도 복사한다.
   - 프로젝트 `.gitattributes`에 `feedback-sdk.*.js -text`를 추가한다. 없으면 Windows의 Git이 줄바꿈을 바꿔 SRI가 어긋나고 위젯이 차단된다.
   - 로그인한 화면이 처음 그려진 뒤 `startFeedback({ screenId, appVersion })`
   - 화면이 바뀌면 `updateFeedback({ screenId })`
   - 로그아웃, 사용자 변경, 컴포넌트 해제 때 `stopFeedback()`
   - 하단 고정 요소와 겹치면 CSS `feedback-hub-root { --feedback-offset: 64px }`
   - 캡처에서 가릴 영역에 `data-feedback-private`
5. **확인.** 아래 검증을 실행한다.

### Python (FastAPI, Starlette)

`assets/feedback_hub.py`는 표준 라이브러리만 쓴다.

```python
hub = FeedbackHub.load(".env")

@app.get("/api/feedback-token")
def feedback_token(user: 로그인한_사용자):
    if hub is None:
        raise HTTPException(404, "피드백 연동이 설정되지 않았습니다.")
    return JSONResponse({"token": hub.token(user["id"]), "project_key": hub.project}, headers={"Cache-Control": "no-store"})

@app.api_route("/feedback-api/v1/{path:path}", methods=["GET", "POST", "PATCH"])
async def feedback_api(path: str, request: Request):
    if hub is None:
        raise HTTPException(404, "피드백 연동이 설정되지 않았습니다.")
    if int(request.headers.get("content-length", 0)) > MAX_BODY:
        raise HTTPException(413, "요청이 너무 큽니다.")
    status, headers, body = await run_in_threadpool(hub.forward, request.method, path, request.url.query, request.headers, await request.body())
    return Response(body, status, headers)
```

### Node (Express, Connect, Vite 미들웨어)

`assets/feedback-hub.mjs`를 쓴다. 본문을 읽는 `express.json()`보다 먼저 연결한다.

```js
app.use(feedbackHandler(feedbackHub(process.env), async (req) => {
  const session = await 세션_조회(req);
  return session && { id: session.userId, expiresAt: session.expiresAt };
}));
```

Next.js처럼 요청 객체가 다르면 `hub.token()`과 `hub.forward()`를 라우트에서 직접 부른다. 세션 만료 시각(초)이 있으면 토큰 만료가 그보다 길지 않게 함께 넘긴다.

### 다른 언어

- 토큰: HS256 JWT. `iss`와 `project_key`는 프로젝트 키, `aud`는 `feedback-hub`, `sub`는 사용자 ID, `iat`, `exp`(최대 300초).
- 전달: `/feedback-api/v1/<경로>`를 `<FEEDBACK_HUB_URL>/api/v1/<경로>`로 보낸다. `feedback`, `notifications` 아래의 GET, POST, PATCH만 허용한다. 헤더는 `Authorization`, `Content-Type`, `X-Feedback-Reviewed`만 넘긴다. 쿠키와 `Origin`은 넘기지 않고 리디렉션을 따라가지 않는다.

## 위젯 교체

1. Hub에서 `pnpm skill:install "<이 프로젝트 경로>"`로 이 폴더를 갱신한다.
2. 프로젝트에서 쓰는 SDK 파일의 SHA-256을 `hub.json`과 비교한다. 같으면 끝낸다.
3. 새 SDK 파일을 복사하고 참조하는 파일명과 SRI를 바꾼 뒤 이전 SDK 파일을 지운다. 이 스킬의 `feedback-widget.js`를 쓰면 두 파일만 교체한다.
4. 프로젝트가 자체 로더나 해시 기록을 쓰면 그 형식을 유지하고 값만 바꾼다.

## 검증

- 로그아웃 상태에서 `/api/feedback-token`이 401이다. 토큰 없는 `/feedback-api/v1/feedback`도 401이다.
- 로그인한 브라우저에서 버튼이 보이고, 접수한 글이 `내 피드백`과 Hub 보드에 나온다. 다른 사용자에게는 보이지 않는다.
- 로그아웃하면 버튼이 사라지고, 사용자를 바꾸면 이전 사용자의 글이 보이지 않는다.
- Hub를 꺼도 이 프로젝트의 원래 기능은 동작한다.
- 브라우저에 내려가는 파일에 `FEEDBACK_HUB_SECRET` 값이 없다.
- 기존 테스트를 다시 돌린다. 실행하지 못한 항목은 미확인으로 보고한다.

로그인 없이 사용자를 고르는 앱은 누구나 다른 사용자로 접수할 수 있다. 이 PC 밖에 공개하기 전에 실제 로그인이 필요하다고 알린다. 로그아웃 뒤에도 이미 발급한 토큰은 최대 5분간 유효하다.
