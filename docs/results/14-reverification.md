# 재검증 결과 — 2026-11-23

로컬 기능 검사는 통과했지만 전체 검증/운영 준비 완료는 아니다. npm test는 기존 DockSlate 해시 불일치로 종료 코드 1이었다. 전달 패치의 실제 적용 오류도 발견해 v2로 수정했고, 원본 복사본에 적용한 242개 파일이 전달 ZIP·현재 후보 소스와 바이트까지 같음을 확인했다. 기존 실패/성공 기록과 원본 파일은 보존했다.

## 이번에 실제 실행한 검사

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| npm test | 1 | 전체 러너의 첫 리소스 검사에서 DockSlate docker.exe 해시 불일치. 기능 검사 실행 전 중단. [로그](14-npm-test.log) |
| npm run build | 0 | Hub contracts·Widget·API·Admin 타입/빌드. [로그](14-hub-build.log) |
| node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts | 0 | 실제 PostgreSQL 인증·프로젝트 권한·댓글/멘션·알림 원자성/격리·상태/재요청: 31 tests/31 pass/0 fail/0 skipped. [로그](14-hub-api.log) |
| npm run test:environment | 0 | 6 tests/6 pass. Docker 실패는 함수 fixture이며 실제 DockSlate 실행 없음 |
| npm run verify | 0 | 필수 파일 27개 구조 검사. 기능 검사와 구분 |
| 후보에서 python -X utf8 scripts/check-feedback.py | 0 | 실제 PyJWT 발급/서명·만료·issuer/audience·프로젝트·세션·로그아웃 차단 5개 그룹 |
| 후보에서 python -X utf8 scripts/check-security.py | 0 | 기존 보안 70개 |
| 후보에서 python -X utf8 scripts/check-api-performance.py | 0 | API/상태/ASGI WebSocket·fixture Kafka 순서 처리 65개 |
| 후보에서 python -X utf8 scripts/check-operational-reliability.py | 0 | 격리 동시 처리·오류/로그 20개 |
| 후보에서 python -X utf8 scripts/check-resource-integrity.py | 0 | 변조/누락·시작 전 포트 확인 11개 |
| 후보에서 node scripts/check-client-env.mjs | 0 | 실제 Vite 빌드/개발 transform 환경 분리 4개. 위 기존 회귀 합계 170개 |
| 후보에서 node frontend/node_modules/typescript/bin/tsc --noEmit -p frontend/tsconfig.json | 0 | 프론트·프록시 타입 |
| 후보 frontend에서 node node_modules/vite/bin/vite.js build | 0 | 실제 프로덕션 빌드 80 modules |
| uv --no-config lock --check --offline --cache-dir artifacts/feedback-integration/uv-cache --python .venv/Scripts/python.exe --no-python-downloads | 0 | 기존 lock 고정 그래프 25개 정합성 |
| uv --no-config pip check --python .venv/Scripts/python.exe --cache-dir artifacts/feedback-integration/uv-cache | 0 | 설치 패키지 호환 |
| node --import tsx --test .local/boiler-ops-archive/live-check.ts + Playwright MCP | 0 | 새 세션의 실제 Host HTTP·PyJWT·Hub DB·Widget·Admin 업무 1 test/1 pass. [로그](14-live-validation.log), [서버 결과](14-live-integration.json), [브라우저 결과](14-browser-integration.json) |
| .local/boiler-ops-archive/check-handoff.ps1 -ArchivePath .playwright-mcp/boiler-reverify-handoff.zip -ExpectedSha256 078c32b1a53465be186610dd3e48dae0f548149bc4d1f1d1fc4ae0ffd1b9b4b1 -InternalCanary 테스트표식 -ResultPath docs/results/14-handoff-integrity.json | 0 | 실제 다운로드 187,448 bytes, 응답 SHA-256과 일치. 공개 댓글 2개·자산 3개 크기/해시·내부 메모 제외 확인 |
| node .local/boiler-ops-archive/check-release.mjs --reverify | 1 | 현재 비밀값의 클라이언트 결과물 17개 일치 0개. DB 권한이 과도해 실패 종료. [결과](14-security.json) |

각 검사 프로세스의 명령/인수/종료 코드는 [14-command-results.json](14-command-results.json), 실제 출력은 14-*.log에 보존했다. 테스트 runner의 stderr에 표시된 의도적 401/503·주입 오류·PowerShell NativeCommandError와 실제 프로세스 종료 코드를 구분했다. 현재 전체 77 tests 재통과를 주장하지 않는다.

실제 사용 전 Node 실행 파일·Hub 패키지/도구 6,392개·브라우저 273개·BoilerOps 런타임 14,428개·PyJWT 설치 파일 18개·Git/uv 5개를 기존 기대 해시로 재검증했다. 미사용 DockSlate를 개별 기능 검사의 리소스 범위에서 제외한 것이며 전체 npm test의 경고/실패를 무시하거나 기대값을 변경하지 않았다.

## 브라우저 실제 흐름

새 가짜 자격/프로젝트/호스트 세션으로 로그인 전 Widget 0개→로그인 200/Widget 1개→320px 배치→부분 화면 수집→접수 201→Admin 로그인 200→담당자 배정/검토 200→공개 댓글/멘션 201·내부 메모 201→진행/반영 200→요청자 공개 답변 확인/내부 메모 제외→재요청 200→검토 복귀 200(version 6)→수동 증빙 201→ZIP 200→공개 답변 알림→로그아웃 200/Widget 제거를 확인했다.

로그아웃 후 session/token/proxy 비인증 요청은 각각 401, 아직 만료되지 않은 기존 JWT의 호스트 프록시 재사용도 401이다. Hub 직접 접근은 기존 최대 5분 계약에 따라 200이다. 즉시 전역 JWT 철회 기능으로 표현하지 않는다. 테스트 DB 입력은 외부 트랜잭션 롤백, 호스트는 임시 SQLite/합성 상태를 사용했다. 실제 비밀번호·서명 키·토큰은 기록하지 않았다.

320×740에서 패널 x=12/right=292.8/top=26/bottom=586, layout/scroll=305였고 AI 버튼과 겹치지 않았다. 실제 운전 차트/WebGL 원본 보존을 확인한 것은 아니다. 로그의 Vite WebSocket ECONNABORTED와 pg의 동일 연결 동시 query 사용 중단 예정 경고도 보존했다. 전자는 합성 화면의 스트림 연결 문제이며 실제 Kafka/WebSocket 운전 회귀 통과로 표시하지 않는다. 후자는 테스트 어댑터/관찰 쿼리 경고이며 라이브러리를 변경하지 않았다.

## 패치 오류와 수정

초기 [v1 패치](boiler-ops-feedback-integration.patch)는 git apply --reverse --check --no-index에서 종료 코드 128, patch fragment without header 오류가 났다. 줄 끝 개행 없는 파일의 diff 행 경계/EOF 표시가 누락됐고 Windows 기본 텍스트 쓰기로 개행도 변환됐다. 원본 파일은 그대로 두고 생성기의 EOF 처리·개행 보존을 수정했다.

새 [v2 패치](boiler-ops-feedback-integration-v2.patch)는 2,906,550 bytes, SHA-256 c3bc97cc82a5aadd0ab9291c4a6a721db3cb782157a650e3a276239cb56c3076이다. 역방향 check는 0이었다. 첫 정방향 적용 자체는 0이었지만 Git의 Windows 줄바꿈 변환으로 .env.example이 LF 1,278 bytes에서 CRLF 1,306 bytes가 돼 바이트 비교가 종료 1이었다.

전역 Git 설정을 바꾸지 않고 검증 명령에만 core.autocrlf=false를 지정했다. 원본 ZIP을 해시 확인 후 새 테스트 디렉터리에 복사하고 아래 두 명령과 242개 파일의 크기/해시 비교를 모두 통과했다. 원본 저장소에는 패치를 적용하지 않았다.

```powershell
git -c core.autocrlf=false apply --check --no-index <v2 패치의 전체 경로>
git -c core.autocrlf=false apply --no-index <v2 패치의 전체 경로>
```

두 명령 각각 종료 0이며 적용 후 파일 목록/바이트가 기존 전달 ZIP·현재 후보 소스·고정 매니페스트와 일치했다. [적용 결과](14-patch-delivery.json). 원본 ZIP·전달 ZIP·v1 패치·기존 기대 해시는 보존했다. ZIP 자체는 교체하지 않았으며 81ffeedb5f4c92b8007a2f7eb138108de7a2ddc35b79650212b131e9694c77b4가 유지된다.

## 미해결·미검증

- DockSlate 0.1.13 실행 파일의 관찰 해시는 D5D3BAEEF0E96BE69BD2E3886160591E9621167878DC8880364A04E6FFA829B6, 기존 기대값은 7F57284751503CCB11BE770D8F716F6C1BD60D8AD460959BC8BFFFE50614A932다. 원인/배포처 검증은 미확정이며 실행하지 않았다. [관찰 기록](14-dockslate-integrity.json).
- DB 연결 역할은 여전히 superuser·CREATEDB·CREATEROLE·REPLICATION·BYPASSRLS다. 최소 권한 실패이며 검토 SQL/서버 환경 값을 적용하지 않았다.
- PostgreSQL 55432 연결은 성공, 기본 Kafka 9092/대체 19092·Ollama 11434는 연결 불가다. 실제 인증 환경 파일의 별도 포트는 읽지 않았고 실제 Kafka/모델/운전 데이터 전체 회귀는 미검증이다.
- 운영 Caddy 라우팅/TLS, API 전체 사용량·저장 한도, 백업/복원, 실제 배포/롤백, 원격 GitHub 전체 이력 검증은 이번에 수행하지 않았다. [기존 18항목 점검](13-release-readiness.md)의 해당 미완료 상태를 유지한다.

제품 코드·의존성·lock·DB 구조·인증 환경 값·운영 데이터는 변경하지 않았다. 수정은 로컬 전달물 생성/검증 도구, v2 패치, 결과 문서다. 삭제 항목 없음. 원본 BoilerOps의 추적 파일 변경 없음도 git status로 확인했다.
