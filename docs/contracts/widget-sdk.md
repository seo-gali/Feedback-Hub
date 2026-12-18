# Widget SDK 계약 v1

## 공개 API

```ts
export interface FeedbackWidgetOptions {
  apiBaseUrl: string;
  projectKey: string;
  getToken: () => Promise<string>;
  screenId?: string;
  appVersion?: string;
}

export interface FeedbackWidgetController {
  updateContext(next: { screenId?: string; appVersion?: string }): void;
  destroy(): void;
}

export function initFeedbackWidget(options: FeedbackWidgetOptions): FeedbackWidgetController;
```

- 현재 작성·미리보기·접수/조회·컨트롤러·화면 자료·공개 대화/멘션·알림·본인 재요청을 구현했다. Hub 단독 작업 1~10 및 전체 업무 E2E 검증을 완료했고 BoilerOps 실제 연동은 미검증이다.
- 중복 마운트 시 기존 위젯을 파괴하거나 재사용하는 정책을 일관되게 적용한다. 중복 버튼 생성은 실패.
- `getToken`은 호스트 서버의 피드백 전용 단기 JWT만 반환. 로그인 세션 쿠키·API 비밀값·개인 접근 키를 직접 넘기지 않는다.
- `screenId`는 호스트의 실제 화면 변경에서 `updateContext`로 갱신할 수 있다.
- 네트워크 오류/캡처 실패 시 호스트 앱이 정상 동작하도록 격리한다.

## 삽입 방식

- 번들은 ESM과 IIFE 두 형식으로 제공한다. 보안 정책에 따라 호스트와 같은 출처에서 정적 파일로 제공할 수 있어야 한다.
- Shadow DOM으로 스타일·이벤트 범위를 제한한다. 호스트의 CSS/Router/전역 상태에 의존하지 않는다.
- React/Vue/정적 HTML 모두 동일 `initFeedbackWidget` 호출만 요구한다.
- 호스트 로그아웃·컴포넌트 해제 시 `destroy()` 호출로 이벤트 리스너/DOM을 정리한다.

### 현재 구현의 사용 규칙

- `apiBaseUrl`은 `/feedback-api/v1` 또는 `http://127.0.0.1:4000/api/v1`처럼 API 접두사까지 포함한다. HTTPS 및 HTTP 루프백만 허용하며 자격 증명·query/hash가 포함된 주소는 거부한다.
- ESM은 `initFeedbackWidget`을 import한다. IIFE는 `window.FeedbackHub.init` 또는 `window.FeedbackHub.initFeedbackWidget`을 사용한다.
- 호스트가 로그인한 뒤 초기화한다. SDK는 호스트의 로그인 화면/세션을 대체하지 않으며 API 요청마다 getToken을 호출한다. 토큰은 요청 메모리에서만 사용하며 storage/로그에 저장하지 않는다. fetch는 `credentials: omit`과 `referrerPolicy: no-referrer`를 사용한다.
- 댓글은 `client_submission_id`를 보내며 실패 후 같은 내용을 다시 등록하면 같은 키를 재사용한다. 성공 전 초안과 키는 위젯 메모리에만 보관한다. 페이지 재로드·위젯 파괴 뒤 재작성할 때는 기존 대화를 먼저 확인한다. 429와 프로젝트 저장량 초과는 오류로 표시하고 성공 처리하지 않는다.
- 한 번들 안의 재초기화는 기존 컨트롤러를 destroy한 뒤 위젯 하나만 마운트한다. destroy는 DOM 제거와 진행 중 fetch 취소를 수행하고, 대기 중 토큰이 나중에 도착해도 새 전송을 하지 않는다.
- 닫기/재열기는 작성 값을 유지하며 성공한 접수만 폼을 초기화한다. 동일 미리보기의 재시도는 같은 client_submission_id를 사용한다. 작성 내용/컨텍스트가 바뀌면 새 제출로 구분한다.
- updateContext는 이후 작성의 screenId/appVersion을 갱신하며, 전송 전 미리보기 상태라면 다시 검토하도록 작성 화면으로 돌아간다. 문제 화면 경로는 pathname만 전송한다.
- `내 피드백 새로고침`과 페이지 이동 때 REST로 읽는다. 자동 폴링·WebSocket/SSE는 없다.
- 화면 자료는 사용자가 선택했을 때만 준비하며 DOM 기반 이미지는 항상 부분 수집이다. 문제 요소/영역·직접 이미지·드래그 마스킹·DOM 제외와 전송 전 검토를 제공한다. 수동 이미지 마스킹이 DOM 텍스트까지 바꾸지는 않으므로 두 자료를 각각 확인해야 한다.
- 텍스트 접수 성공 뒤 파일만 실패하면 피드백은 유지하고 부분 완료로 표시한다. 미완료 자료만 재시도하며 이 동안 원문을 바꿔 새로운 피드백으로 중복 접수하지 않는다.
- destroy는 이벤트를 AbortSignal로 해제하고 초안/미리보기/메모리 참조를 정리한다. 이미 서버에서 커밋된 요청을 취소하거나 되돌린다는 보장은 아니다.

## 필수 UI

- 상시 접근 가능한 피드백 버튼.
- 유형/제목/내용, 영역·전체 화면 캡처, 직접 이미지 첨부, DOM 정적 스냅샷, 전송 전 미리보기.
- 화면 좌표/요소 위치 지정, 민감정보 검토 안내.
- 작성 중 단순 닫기/재열기 시 텍스트·선택값 유지. 전송 완료 시 초기화.
- `내 피드백`·공개 답변·재요청 표시.

## 범위 외

- 호스트 로그인 화면 구현, 호스트 백엔드 권한 정책 대체, 브라우저 자동 녹화, WebSocket, 사용자 행동 리플레이.
