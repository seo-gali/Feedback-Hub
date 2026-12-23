# Feedback Hub 작업 지침

현재 사용자 지시 → `.project/plan.md` → `docs/contracts/*` → `docs/instructions/*` → `AGENTS.md` → `README.md` 순으로 따른다. 레거시 보드 사진은 참고용이다.

## 설계와 권한

- API·Admin·Widget 모노레포와 TypeScript, Node 26, Express 5, PostgreSQL 18, React/Vite, Web Components/Shadow DOM을 유지한다. 스택 변경은 근거·영향·대안을 기록하고 승인을 받는다.
- 웹·데스크톱·CLI·AI 프로젝트는 [확장 지시서](docs/instructions/03-project-integration.md)와 [클라이언트 연동](docs/integrations/project-clients.md)을 따른다. 활동은 Codex, 네이티브 접수는 Rust로 검증한다.
- 댓글·알림은 REST와 DB로 처리한다. 실시간 푸시, 소스 자동 수정·커밋, `apps/demo` 재생성은 금지한다.
- 담당자는 프로젝트 구성원 중 최대 1명이다. 멘션은 별도 사용자 ID로 선택해 알린다.
- 서버에서 프로젝트 외 접근, 요청자의 내부 메모·첨부 열람, 타인 알림 접근을 차단한다. 이미지·DOM·HTML·ZIP은 저장·전송 전에 권한을 확인하고 민감정보를 가린다. HTML·DOM은 정적 표시만 허용한다.
- 별도 저장소 BoilerOps의 기존 기능과 DockSlate 소스·기존 컨테이너·볼륨을 변경하지 않는다.

## 변경과 보안

- JS/TS 패키지는 `pnpm`만 사용한다. 의존성·잠금 파일 변경은 기존 승인 절차를 따른다. SQL은 다음 번호의 마이그레이션으로만 추가한다.
- 새 코드 주석은 금지한다. `node scripts/check-comments.mjs`로 검사하고 기존 SQL 주석 삭제 시에만 `--prune`으로 기준선을 줄인다. `/delete-comment`는 [저장소 스킬](skills/delete-comment/SKILL.md)을 따른다.
- 외부 파일·문서·패키지는 출처 URL, 버전·커밋, 파일명, 크기, SHA-256 이상 해시와 패키지 integrity를 `docs/results/`에 기록한다. 새 버전은 이력을 보존하고 가능하면 배포처 서명·체크섬과 대조한다.
- 복사본·캐시도 실행·설치·참조 직전에 해시를 재검증한다. 기록 누락·불일치·검증 불가 시 사용을 중단하고 보고한다. 기대값 덮어쓰기와 해시 일치를 근거로 한 권한 확대는 금지한다.
- 승인 없는 배포·푸시·운영 DB 변경·외부 전송·데이터 삭제를 금지한다. 비밀값이나 HTTP 본문을 기록하지 않는다.

## 접근성

**웹접근성을 준수하는지 전체 검수해주세요.**

- 화면 변경과 배포 전 Admin, Widget, 공개 페이지에서 키보드만으로 진입·실행·닫기·복귀를 점검한다. 시각 순서와 Tab 순서, 초점 표시, 오류 위치 이동, 확대와 모바일 화면을 확인한다.
- 스크린리더로 제목·영역·입력 이름·이미지 대체 텍스트·상태와 오류 알림을 확인한다. DOM·접근성 트리 검사와 실제 낭독 결과를 구분해 미검증 항목도 기록한다.

## 검증 순서

저장소 루트에서 해당 단계만 실행한다. [자동화 기록](docs/results/25-workflow-automation.md)과 [백업 절차](docs/security/backups.md)를 참고한다.

- 새 작업은 `pnpm context --start` → `pnpm preflight`로 시작한다. 재개 시 `pnpm context`, 도구·DB 변경 시 `pnpm preflight`, 상시 API와 Admin 진단 시 `pnpm doctor`를 쓴다. [기존 명령](docs/results/28-workflow-shortcuts.md)과 [실행 예시](docs/results/31-workflow-ops.md)를 참고한다.
- 일반 테스트는 전용 테스트 DB와 트랜잭션 롤백을 우선한다. 매 테스트마다 DB를 만들지 않는다. 초기화·마이그레이션·복원 등 독립 상태가 필요할 때만 새 DB를 만든다.
- Hub는 18의 55433 포트를 사용한다. 17 원본 볼륨과 덤프를 보존한다. 17 컨테이너와 이미지는 제거했다. `pnpm env:test`와 `pnpm dev:check --start`는 17 호환성 검사이므로 필요시 하나만 실행한다. 도구 캐시는 해시 재검증 후 사용하고 오류 시 삭제·덮어쓰기 없이 중단한다.
- 수정 중 `pnpm verify:changed` → 실패 시 `pnpm diagnose --verify` → 원인 수정 → `pnpm verify:retry` 순서로 진행한다. `pnpm report --verify`로 기록하고 `pnpm clean:temp`로 잔여물을 확인한다. 부분 검증은 아래 전체 검증을 대체하지 않는다.

1. **수정 후** `.env`의 `OPERATIONAL_TEST_DATABASE`에 [기존 격리 DB](docs/results/30-node26-verification.md)를 지정하고 5174를 비운 뒤 `pnpm verify:full`로 전체 회귀·권한 검사와 임시 권한 회수를 확인한다. 종료 후 `pnpm clean:session`으로 목록을 보고 `pnpm clean:session <이번 UUID>`로 해당 실행만 정리한다.
2. **BoilerOps 반영 전** `node scripts/workflow.mjs boilerops '<원본 경로>' 'packages/widget/dist/widget.iife.js'`로 v3 패치·SDK 해시·SRI·Git 상태·적용 가능성을 확인한다. 소유권 검사 우회와 자동 적용을 금지한다. [실제 브라우저 회귀](docs/instructions/02-boiler-ops-integration.md)는 별도로 수행한다.
3. **승인된 배포 전** `node scripts/workflow.mjs release '.local/workflow/<통과한 verify 결과>.json'`으로 후보를 확정한다.
4. **반영·롤백 후** `node scripts/workflow.mjs smoke 'http://127.0.0.1:4000'`으로 API·DB를 점검한다. 원격은 HTTPS를 사용한다. 인증 검사는 Admin 출처·소속 키·비소속 키를 차례로 추가하고 `FEEDBACK_SMOKE_LOGIN_NAME`, `FEEDBACK_SMOKE_PASSWORD`를 환경 변수로 전달한다. 승인된 테스트 접수만 마지막에 동일 UUID를 붙여 재검사한다.

## Git 반영

- 커밋 전 대상 파일만 `git add -- <경로>`로 선택하고 `pnpm git:check`로 스테이징 목록·비밀값·대용량 파일·원격을 검사한다. 미스테이징 파일은 검사 대상에서 제외된다.
- 사용자에게 대상과 범위를 확인받은 경우에만 `pnpm git:publish --approved <검사 식별자> "커밋 메시지"`를 실행한다. 변경 시 재검사한다. 푸시 실패 시 기존 커밋과 원격을 먼저 확인한다. 강제 푸시는 금지한다.

`.local/workflow/`의 실행 기록을 보존하고 명령·종료 코드·확인한 동작·실패·미실행 항목을 [구현 결과](docs/results/01-implementation.md)에 남긴다. 구조 검사만으로 기능 통과를 선언하지 않는다.
