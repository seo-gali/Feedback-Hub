# BoilerOps Agent — Feedback Widget 첫 번째 실서비스 연동

- 공식 저장소: https://github.com/seo-gali/boiler-ops-agent
- 검토 기준: 2026-11-20 공개 `main` 브랜치의 README, `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/session.tsx`, `frontend/vite.config.ts`, `frontend/package.json`, `docker-compose.yml`, `AGENTS.md`.
- 실제 로컬 소스·원본 CSV·운영 키·실행 화면은 이 ZIP에 없으므로 **아직 연동·테스트하지 않음**.

## 현재 확인한 사실

| 항목 | 확인 내용 |
|---|---|
| 웹 | React 19 + Vite 7 + TypeScript, `frontend/src/main.tsx`에서 `SessionGate`가 `<App />` 감쌈 |
| 인증 | `/api/session` 세션 확인, 사용자 `user_id`와 `viewer/operator` 역할. 개인 접근 키는 로그인 때만 사용 |
| 화면 | 모니터링·그래프·AI 질문·5분 예측·승인 연습. React Three Fiber/Three.js 사용 |
| 실시간 | WebSocket(설비 스트리밍), Kafka. **Feedback Hub의 WebSocket 금지와 무관하므로 변경 금지** |
| 실행 | 저장소 루트 `npm start` → Python `uv run --frozen python scripts/start.py`, 127.0.0.1:5173 |
| 컨테이너 | 기존 Compose는 Kafka. Docker 컨테이너 엔진은 DockSlate를 사용 가능 |
| Vite/CSP | Vite `/api` 프록시가 기존 FastAPI로 연결. Preview CSP가 `script-src 'self'`, `connect-src 'self'` 등 제한 |
| 실행 요건 | Node.js >=22.12, Python 3.13, uv, Ollama, 원본 CSV(저장소 미포함), 세션 접근 키 |

## 아키텍처

```text
Browser: BoilerOps React (127.0.0.1:5173)
  ├─ 기존 UI /api/* → BoilerOps FastAPI (기존 세션 유지)
  ├─ Feedback Widget (정적 빌드 SDK를 호스트와 같은 출처로 제공)
  └─ Feedback API 호출(독립 경로 /feedback-api/*)
         ↓ (Vite 로컬 프록시 또는 같은 출처 리버스 프록시)
Feedback Hub API (127.0.0.1:4000)
  ├─ 전용 토큰 검증 및 프로젝트 권한
  ├─ PostgreSQL (DockSlate Docker/Compose, localhost:55432)
  └─ 이미지/DOM/댓글/알림/ZIP

Admin (localhost:5174) → Feedback Hub API
BoilerOps 기존 Kafka / WebSocket / 인증/모델/데이터는 위 경로와 독립
```

## 연동 원칙

1. `boiler-ops-agent`는 **별도 Git 저장소**. Hub 안으로 소스 코드 복사·하위 폴더 이식하지 않음.
2. SDK는 공개 `initFeedbackWidget({ apiBaseUrl, projectKey, getToken, screenId?, appVersion? })` 계약 유지. 화면별 라우팅이 아니라 **현재 화면 상태(view)**로 구분되는 경우 `screenId`는 host가 제공하는 실제 view 값을 사용하거나 정적 값만 전달하지 않고 상태 갱신 API 지원 여부를 먼저 점검.
3. 안전한 기본 삽입 위치는 인증 이후 React 계층(`SessionGate` 아래). 실제 로컬 코드를 확인한 뒤 단일 루트 마운트.
4. BoilerOps 기존 `/api` 프록시는 건드리지 않음. Widget의 허용된 경로만 독립 접두사 `/feedback-api`로 프록시: Hub 쪽 `/api`와 rewrite 관계를 테스트한 후 사용. `127.0.0.1`/`localhost` origin 차이 주의.
5. Preview CSP의 `script-src 'self'`, `connect-src 'self'`와 충돌하지 않도록 SDK 자산과 API를 호스트 동일 출처에서 제공하는 경로를 우선. 호스트를 전체 외부 도메인 허용으로 완화하지 않음.
6. `user_id`의 원본 시스템 역할(`viewer/operator`)을 Hub의 관리자 권한(`member/admin`)으로 자동 승격하지 않음. Hub 프로젝트 회원 관계는 Hub 서버에서 검증.
7. 기존 세션을 확인한 **호스트 FastAPI**가 Feedback Hub 전용 짧은 유효기간 JWT를 발급하는 최소 엔드포인트 설계. Hub는 `iss`, `aud`, `exp`, 프로젝트/계정 매핑 검증. 두 서버 공유 서명 비밀값은 별도의 로컬 환경 변수로만 전달하고 **브라우저·로그·ZIP·커밋에 남기지 않음**. BoilerOps의 개인 접근 키/세션 쿠키를 Widget 인증 값으로 재사용하거나 Hub로 전송 금지.
8. BoilerOps AGENTS.md는 새 의존성·lock 변경 및 운영 환경/시크릿 수정 등에 명시적 승인을 요구. 모듈 복사/동일 출처 자산 제공 등 **기존 의존성 변경 없는 방식부터** 검토. 범위를 넘는 변경은 멈추고 승인 범위 기록.
9. 다른 앱에서 동일 위젯을 쓰기 위한 구조는 유지. BoilerOps 전용 분기를 widget 자체에 넣지 않음.

## 캡처·HTML 테스트에서 가장 중요한 제약

- 공장 화면의 React Three Fiber/Three.js는 WebGL canvas 기반. DOM 스냅샷 JSON·정적 HTML이 3D 장면/재생 상태를 원래대로 복원한다고 주장할 수 없음.
- DOM 이미지 캡처가 canvas/WebGL을 포함하지 못하거나 검게 렌더링될 수 있으므로 실제 결과를 원본 화면과 비교. 캡처 실패/불완전 시 사용자에게 경고하고 직접 PNG/JPEG/WebP 첨부 허용.
- WebGL 캡처 성공률 때문에 기존 Three.js `preserveDrawingBuffer`나 렌더링 모드, 스트리밍 타이밍을 임의 변경하지 않음.
- 선택된 센서·운전 이력·차트 데이터·AI 대화에는 민감 데이터가 있을 수 있으므로 이미지/HTML에 포함될 수 있는 데이터의 공개 범위를 검증. 개인 접근 키·세션 데이터·입력 중인 비밀번호는 캡처 금지.
- 운영 데이터 원본 CSV가 없거나 Ollama 실행이 불가하면 테스트 불가 항목을 **미검증**으로 기록. 샘플 센서값·실행 증빙을 꾸며내지 않음.

## 최소 E2E

1. BoilerOps 자체 `npm start` 실행 및 로그인 성공, 기존 주요 화면·WebSocket 스트림 유지.
2. 인증 완료 후 피드백 버튼 노출; 로그아웃/세션 만료 후 제출 차단.
3. 현재 화면 `screenId`와 viewport·위치·환경 메타데이터 저장.
4. 모니터링(WebGL)·기간 그래프·AI 화면을 캡처한 이미지/HTML/DOM을 비교하고 누락 여부 기록.
5. 피드백 접수 → Hub Admin 목록 → 담당자 배정 → 의뢰자/담당자 댓글 → @멘션 → 알림 → 재요청 → ZIP 출력까지 확인.
6. 기존 BoilerOps 인증·예측/조회/승인 연습·Kafka·WebSocket 회귀 검사 및 빌드/E2E.
7. 프로젝트·사용자간 첨부/알림/HTML/ZIP 접근 통제와 캡처 민감정보 누출 검사.

## 문서 링크

- [BoilerOps README](https://github.com/seo-gali/boiler-ops-agent/blob/main/README.md)
- [SessionGate](https://github.com/seo-gali/boiler-ops-agent/blob/main/frontend/src/session.tsx)
- [앱 진입점](https://github.com/seo-gali/boiler-ops-agent/blob/main/frontend/src/main.tsx)
- [Vite/CSP](https://github.com/seo-gali/boiler-ops-agent/blob/main/frontend/vite.config.ts)
- [DockSlate README](https://github.com/seo-gali/dockslate/blob/main/README.md)
