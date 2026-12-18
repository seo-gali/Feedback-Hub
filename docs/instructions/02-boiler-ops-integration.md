# BoilerOps Agent 독립 연동 작업 지시

> 별도 저장소 작업. Feedback Hub에서 SDK·REST API 구현 및 로컬 검증이 끝나기 전 원본 프로젝트는 변경하지 않는다.

## 입력

- Hub SDK 공개 계약: `docs/contracts/widget-sdk.md`
- Hub REST API 계약: `docs/contracts/api.md`
- 최초 프로젝트 식별자: `boiler-ops-agent`
- Host 저장소: https://github.com/seo-gali/boiler-ops-agent

## 작업

1. 원본 저장소의 `AGENTS.md`, `README.md`, `frontend/src/session.tsx`, `frontend/src/main.tsx`, `frontend/vite.config.ts`, `backend` 인증 경로를 먼저 읽는다.
2. 호스트가 세션을 검증하고 **전용 단기 JWT**를 발급하는 최소 FastAPI 엔드포인트를 작성한다. 서명 비밀은 환경 변수에만 저장. `PyJWT` 의존성 추가가 필요하면 원본 저장소의 의존성 변경 정책과 충돌하는지 먼저 확인한다.
3. 로그인 후 위젯을 한 번만 마운트하고 로그아웃 시 정리. 호스트 기존 인증/상태 흐름에 간섭하지 않는다.
4. 정적 SDK 자산을 같은 출처에서 전달하고 `/feedback-api/v1` 경로를 Hub `/api/v1`로 프록시. 기존 `/api` 프록시는 손대지 않는다.
5. 스크린 이름과 앱 버전을 실제 호스트 화면 변경에 맞게 전달.
6. 기존 모니터링·AI 질문·실시간 WebSocket과 분리해 피드백 작성→조회→재요청 확인.
7. WebGL·그래프 캡처 결과와 실제 화면을 비교하고 지원하지 않는 장면은 실패로 기록.
8. 원본 서비스 회귀 테스트와 Hub E2E를 분리해 기록.

## 완료 기준

- 로그인 전 위젯 접근 불가, 로그아웃 후 토큰을 통한 접수 불가.
- Hub API가 기존 BoilerOps DB와 무관하게 작동.
- 원본 `/api/*`·WebSocket·Kafka가 기존과 같이 동작.
- 중복 마운트/가로 스크롤/스타일 충돌 없음.
- 외부 저장소에서 수정된 파일, 추가한 의존성, 실제 테스트 명령과 결과 기록.

## 정지 조건

- 기존 인증 토큰/접근 키를 위젯에 전달해야 하는 설계가 필요해진 경우.
- 운영 비밀키/실제 운전 데이터 접근이 필요한 경우.
- 원본 AGENTS.md의 보안·의존성·커밋 승인 규칙과 충돌하는 경우.
- WebGL 캡처를 위해 원본 Three.js 렌더러 설정을 변경해야 하는 경우.

이 경우 변경을 강행하지 않고 막힌 지점과 대안을 기록한다.
