# CODEX_TASK.md — Feedback Hub 실행 지시

## 사전 읽기

1. `AGENTS.md`
2. `.project/plan.md` (Notion 기획서 원본)
3. `docs/architecture/system.md`
4. `docs/architecture/data-and-auth.md`
5. `docs/architecture/capture-and-storage.md`
6. `docs/contracts/api.md`, `widget-sdk.md`, `handoff-zip.md`
7. `docs/instructions/01-implementation.md`
8. `docs/integrations/boiler-ops-agent.md`, `dockslate.md`

## 구현 목표

이 프로젝트를 **실행 가능한 웹 전용 공통 피드백 플랫폼**으로 구현한다. 시작 당시 소스는 골격이며 주요 기능은 미구현이었다. 기획에 있는 모든 기능을 한꺼번에 성공 처리하지 않고 각 작업의 실제 완료 기준으로 진행한다. 현재 실행 결과는 docs/results/01-implementation.md에서 관리한다.

## 작업 범위

- `docs/instructions/01-implementation.md`의 작업 1~10을 순서대로 수행.
- API(Express/PostgreSQL), Admin(React/Vite), Widget(Web Components/TypeScript) 연결.
- Hub 로컬 로그인/프로젝트별 권한, 호스트 단기 JWT 검증, 피드백 CRUD.
- 이미지/DOM JSON/정적 HTML/첨부, 채팅형 댓글·멘션·알림, 상태·재요청.
- 개발 ZIP 및 수정 결과 수동 증빙, 권한별 API와 Playwright E2E.
- 원본 BoilerOps는 **Hub 기능 완료 후** `docs/instructions/02-boiler-ops-integration.md`를 읽고 별도 저장소에서 작업.
- DockSlate 엔진 확인은 읽기 전용으로 시작. 기존 Kafka·컨테이너·볼륨 유지.

## 보고

- 작업별 수정 파일·구현된 기능·빌드/테스트 결과·미완료 항목 보고.
- 테스트 실행 기록 없이 `README.md`의 미구현 표시 삭제 금지.
- 기존 프로젝트와 충돌하는 기술 변경이 필요한 경우 근거와 범위를 먼저 보고.
- Hub와 BoilerOps의 검증 상태를 구분. 운영 배포·원격 저장소 푸시는 하지 않는다.
