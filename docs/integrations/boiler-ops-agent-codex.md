# BoilerOps Agent — Codex용 별도 저장소 지시

Hub 구현이 완료되기 전에는 BoilerOps Agent의 원본 코드를 변경하지 않는다.

1. `boiler-ops-agent/AGENTS.md` 및 원본 README를 먼저 읽는다.
2. Hub의 `docs/instructions/02-boiler-ops-integration.md`와 `docs/contracts/widget-sdk.md`, `docs/contracts/api.md`를 확인한다.
3. 원본 인증·API·Kafka·WebSocket·WebGL·AI 기능을 유지하면서 위젯 부착과 단기 JWT 발급/동일 출처 프록시만 구현한다.
4. 원본 의존성 변경은 저장소 규칙 확인 후 진행한다. 전용 비밀키를 브라우저·Git·로그에 노출하지 않는다.
5. 로그인/로그아웃, 기존 화면, 피드백 전송, 캡처·DOM 한계, Hub 관리자 처리까지 E2E 실행 후 근거 기록.
6. 운영 배포와 외부 푸시는 사용자 승인 없이 하지 않는다.
