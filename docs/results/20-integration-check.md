# 기능·BoilerOps 로컬 연동 점검 — 2026-11-26

백업은 [로컬 검증 완료·운영 전환 보류](19-scheduled-backups.md)로 종료했다. 외부 경로를 더 요청하지 않으며 BACKUP_EXTERNAL_DIR 공백, 예약·자동 삭제 비활성, 기존 DB·첨부·백업 보존 상태를 유지한다. 새 백업/복원·보존 정책 작업은 수행하지 않았다.

Hub API와 별도 BoilerOps 후보의 실제 HTTP·브라우저 연동을 재검증했다. 후보에 고정된 이전 SDK에 댓글 재시도 키가 없음을 확인해 최신 Hub 빌드를 새 이름의 파일과 SRI로 연결했고, 저장 응답 유실 후 재전송이 하나의 댓글로 수렴하는 것을 실제 호스트 화면에서 확인했다. 원본 BoilerOps에는 반영하지 않았다.

## 점검과 최소 변경

- 최초 후보의 기존 전달 파일 242개는 전부 이전 전달 manifest와 일치했다. 기존 SDK의 SHA-256/SRI도 일치했지만 현재 Hub SDK와 달랐고 댓글 POST에 client_submission_id를 보내지 않았다. [변경 전](20-before-sdk-update.json).
- Hub의 현재 widget.iife.js를 후보 frontend/public/feedback-hub/widget-eeb2851d5be0.iife.js로 추가했다. metadata의 path·SHA-256·SRI만 갱신했다. 이전 widget.iife.js와 이전 전달 ZIP/패치는 보존했다. [새 자산 기록](20-sdk-resource.json).
- 현재 후보 SDK와 Hub SDK는 바이트까지 같다. SHA-256은 eeb2851d5be088574a33e5691a18e747a490bb1b825a63f994213d54605aca35다. 원본 API/FastAPI·세션·Kafka·WebSocket·AI·DB 코드나 의존성/lock은 바꾸지 않았다.
- 원본 저장소의 HEAD를 .git 참조 파일로 읽어 기존 36186b58e965cff0bae0e8cbb6191433bcba2cc0임을 확인했다. 원본의 FeedbackWidget.tsx와 backend/app/feedback.py는 없다. 원본 연동이 적용됐다고 표시하지 않는다.
- 설치된 Git 실행 파일은 기존 고정 해시와 달라 실행하지 않았다. 버전 정보는 2.56.1.windows.1로 관찰됐지만 갱신 원인/배포처 진위는 확인하지 않았다. 따라서 원본 git status가 깨끗하다고 주장하지 않는다. [현재 상태·관찰 해시](20-current-integration-state.json).

SDK 갱신은 격리 후보의 metadata 1개 수정과 새 자산 1개 추가뿐이다. 후보 소스의 나머지 기존 전달 파일은 변경하지 않았다. 이번 후보 SDK 수정은 과거 전달 ZIP/패치에 포함되지 않으며 그 전달물은 이전 검증 시점의 기록으로 유지한다.

## 실제 검증

| 명령/범위 | 종료 코드 | 실제 결과 |
|---|---:|---|
| Node SHA-256·기존 Node 리소스 검사 | 0 | 6392개 일치. 미사용 DockSlate 실행 없음 |
| `node .local/boiler-ops-archive/verify-runtime.mjs` | 0 | 후보 Python/프론트 의존성 14428개 해시 일치 |
| PyJWT 설치 파일 검사 | 0 | 기존 18개 해시 일치 |
| Git/uv 도구 목록 검사 | 1 | Git 실행 파일 해시 불일치로 중단. Git을 실행하거나 기대 해시를 바꾸지 않음 |
| `node .local/integration-current-state.mjs` | 0 | 기존 후보 파일·SRI·현재 SDK·원본 연동 파일 존재 여부의 읽기 전용 확인 |
| `node .local/update-integration-sdk.mjs` | 0 | 별도 후보의 새 SDK 복사 전후 해시·SRI·이전 자산 보존 확인 |
| `node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts tests/snapshot.test.ts tests/zip.test.ts` | 0 | Hub API·인증·권한·댓글·알림·상태·스냅샷·ZIP 36 tests/36 pass |
| 후보 `python -X utf8 scripts/check-feedback.py` | 0 | 실제 PyJWT 서명/만료/issuer/audience/프로젝트·호스트 세션·로그아웃 5개 그룹 |
| 후보 frontend `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 | 후보 타입 검사 |
| 후보 frontend `node node_modules/vite/bin/vite.js build` | 0 | 새 고정 SDK를 포함한 프로덕션 빌드 |
| `node --import tsx --test .local/boiler-ops-archive/live-check.ts` 및 실제 Playwright MCP | 0 | 새 세션의 HTTP·PyJWT·Hub DB·Widget·Admin 흐름 1 test/1 pass. [최종 로그](20-live-validation.log) |
| 브라우저 다운로드 ZIP의 응답 SHA-256·파일별 검증 | 0 | 83950 bytes, 공개 댓글 3개·자료 3개·재시도 댓글 1개·내부 메모 제외 |
| `npm run lint` | 0 | 직접 작성 표기·주석 정책 통과. 기존 적용 SQL 주석 13개·신규 0개 |

[호스트 JWT 로그](20-host-feedback.log), [Hub API 로그](20-hub-api.log), [현재 후보 상태](20-current-integration-state.json), [브라우저 단계별 증거](20-browser-integration.json), [최종 서명/세션 결과](20-live-integration.json), [ZIP 무결성](20-handoff-integrity.json)에 실제 결과를 기록했다. 검사 개수에는 상위 테스트가 포함된다. 전체 npm test나 기존 77개 전체 E2E를 재통과했다고 표시하지 않는다.

실제 브라우저는 다음을 확인했다.

1. 로그인 전 위젯 없음 → 호스트 로그인 후 위젯 한 개와 새 SRI 자산 로드. 320×740에서 패널 x=12/right=292.8/top=26/bottom=586으로 화면 안에 배치됐다.
2. 화면 자료 검토 후 접수 201. 이미지·DOM·정적 HTML 자료 3개와 snapshot 1개를 확인했다. 합성 호스트 화면의 정적/부분 수집이며 실제 WebGL/운전 화면 전체 복원을 주장하지 않는다.
3. 실제 호스트 프록시에서 댓글 DB 저장 응답을 중단한 뒤 같은 초안으로 재전송. 동일 client_submission_id, 201→200, 표시 댓글 한 개와 ZIP 안의 해당 댓글 한 개를 확인했다.
4. Admin 로그인 → 담당자/검토(version 2) → 공개 댓글/멘션·내부 메모 → 진행(version 3) → 반영(version 4).
5. Widget에서 공개 답변 조회·내부 메모 제외 → 재요청(version 5) → Admin 검토 복귀(version 6)·수동 증빙 201·ZIP 다운로드 200.
6. 요청자 알림 조회와 내부 메모 비노출, 호스트 health 200 → 실제 .session-logout 버튼 클릭 → 위젯 제거·호스트 세션 401.
7. Node 검사가 아직 만료되지 않은 같은 JWT를 다시 사용해 호스트 피드백 프록시 401을 확인했다. Hub 직접 접근은 기존 최대 5분 계약대로 200이다. 즉시 전역 JWT 폐기 기능을 구현했다고 표현하지 않는다.

검증용 호스트는 별도 후보의 실제 FastAPI·세션·PyJWT·React/Vite·프록시를 사용했고 모니터링 상태는 합성 fixture다. 테스트 자격·서명 키는 운영 비밀과 구분하며 실제 비밀값/JWT는 출력하지 않았다. Hub 입력은 관리 접속의 외부 테스트 트랜잭션에서 실행 후 롤백했다. 이번 HTTP/E2E를 API 실행 계정 권한 검증의 대체로 사용하지 않는다. 제한 계정 자체의 실제 검증은 결과 17/18을 유지한다.

## 실패/환경 관찰의 구분

- 최초 Python 호출은 작업 디렉터리와 상대 실행 파일 경로를 잘못 조합해 실행되지 않았다. 절대 경로로 수정했다. 이후 PowerShell의 ErrorActionPreference=Stop이 의도한 native stderr의 보안 거부 로그를 실패로 처리해 wrapper가 종료했다. 실행 파일 존재를 먼저 검사한 뒤 실제 프로세스 종료 코드를 확인하는 방식으로 재실행해 0을 확인했다. [stderr 시도](20-host-feedback-ps-attempt.log).
- 최초 브라우저는 접수 후 자동 상세 표시를 잘못 기대했고, 댓글 표시를 스레드 로드 전에 세었다. 실제 목록/상세 이동과 해당 댓글 표시 대기로 수정했다. 제품이 저장하지 않았다고 판정하지 않았다.
- 첫 전체 live 검사는 `operator · 로그아웃` 버튼을 정확한 `로그아웃` 이름으로 찾다가 실패했고, 로그아웃 전에 종료 신호까지 보내 200≠401로 종료 1이었다. [실패 로그](20-live-first-attempt.log)를 보존했다. 새 세션에서 실제 .session-logout 클릭·세션 401·위젯 0을 확인한 경우만 종료 신호를 보내 최종 종료 0을 확인했다.
- 이전 ZIP 검사 도구는 과거 시나리오의 공개 댓글 수 2개를 고정해 실패했다. 이번 시나리오의 재시도 댓글·공개 답변·재요청 각 한 개, 서로 다른 ID 3개를 명시적으로 검증한 새 검사로 통과했다. 기존 검사나 ZIP을 덮어쓰지 않았다.
- 합성 호스트의 Vite WebSocket ECONNABORTED와 페이지 전환/의도한 응답 중단의 네트워크 오류는 로그에 보존했다. 실제 Kafka/WebSocket/AI 운전 회귀 성공으로 바꾸어 해석하지 않는다. 실제 Kafka/AI의 이전 통과는 결과 15에 별도로 유지한다.

## 남은 범위

- 원본 BoilerOps 적용·현재 후보를 담은 새 전달물 생성은 이번에 수행하지 않았다. 기존 전달 ZIP/패치는 SDK 갱신 전 버전이다.
- 원본 작업 트리의 git status는 도구 해시 변경으로 미검증이다. 직접 확인한 HEAD/파일 존재 여부와 구분한다.
- 전체 npm test의 DockSlate 해시 문제, 직접 Chrome의 이전 고정 리소스 문제, 실제 배포·Caddy·TLS·운영 롤백 검증은 별도 미완료다.
- 백업은 현 단계 종료다. 외부 백업·예약·보존 정책은 실제 운영 배포 준비 시 검토하며 경로를 다시 요구하지 않는다. 기존 데이터·첨부·백업을 삭제하지 않았다.

새 패키지 설치·버전/lock 변경·Git Push·배포·보안 설정 완화·기존 컨테이너/볼륨 조작 없음. 검증용 서버만 종료했다. 외부 다운로드는 없고, 로컬 앱에서 받은 ZIP은 응답 SHA-256 9bc9a7cc7aa2b38a2b87904cc28e0a6c2da5001a9d2dd27415c191f37eb32655를 참조 직전에 대조했다. SDK의 새/이전 해시와 SRI는 20-sdk-resource.json에 함께 보존했다.
