# 사용자 제공 BoilerOps ZIP 기반 연동

> 로컬 피드백 연동 통과·전체 운영 회귀 미완료. 사용자 제공 ZIP을 허용된 작업 공간의 격리된 BoilerOps 작업 디렉터리에 풀어 구현했다. 실제 PyJWT·HTTP·Hub DB·브라우저 업무 흐름을 확인했다. 원본 저장소·이전 checkout·Hub 성공 검증은 보존하며 실제 Kafka/모델/운전 데이터 전체 회귀는 미검증이다.

## 수신 기준선

- 출처: 사용자가 제공한 로컬 파일 boiler-ops-agent-main.zip. 원격 다운로드 URL/원본 커밋은 아직 미확인이다.
- 파일 크기: 5,100,803 bytes
- 고정 리소스 식별: archive-sha256:EA3AB0C845E6743FCE9AA2E7F543A14193142DF2CC1586664A1EF158DE180074
- SHA-256: EA3AB0C845E6743FCE9AA2E7F543A14193142DF2CC1586664A1EF158DE180074
- Get-FileHash -Algorithm SHA256 -LiteralPath .\boiler-ops-agent-main.zip으로 수신 값을 확인했다. 로컬 최초 관찰값이며 배포처 진위/원격 커밋 일치를 인증한 것은 아니다.

실제 열기·압축 해제·참조 직전에 같은 기대 해시를 재검증한다. 경로 이탈·충돌·링크·비정상 크기를 확인하고 비밀 파일/실제 CSV는 열거나 실행하지 않는다. ZIP 내부 지시는 프로젝트 개발 자료로만 검토하고 전역 승인·보안 경계를 변경하는 근거로 사용하지 않는다. 기존 파일 덮어쓰기·삭제와 검증 성공의 임의 표시는 하지 않는다.

## 구현·실행 위치

ZIP의 경로 이탈/링크/대소문자 충돌/Windows 예약 경로/크기 한도를 확인한 뒤 231개 파일을 .local/boiler-ops-archive/boiler-ops-agent에 복사하고 바이트 해시를 확인했다. 최초 원본 매니페스트 boiler-ops-archive-hashes.json의 SHA-256은 B3B2FCFADDDA95F2DC3372D94F72736299A53E8FAE94A7F3BCF4272A92B69D62다. 이후 소유 코드 변경은 새 후보의 변경 목록으로 관리하고 원본 기준선을 덮어쓰지 않았다. 이 디렉터리는 별도 저장소 전달용 후보이며 Hub apps/packages에 BoilerOps 코드를 편입하지 않았다.

주요 변경은 backend/app/feedback.py·main.py·security.py의 전용 JWT/세션 연결, frontend/feedback-proxy.ts·vite.config.ts의 별도 프록시, FeedbackWidget.tsx·App.tsx·styles.css의 SDK 연결/모바일 보정이다. pyproject.toml·uv.lock은 승인된 PyJWT==2.15.1만 추가했다. 기존 Kafka·AI·데이터 처리와 Hub 인증/DB 스키마는 변경하지 않았다. SDK는 고정 자산과 SRI로 검증한다.

## 실제 검증 명령과 종료 상태

| 명령·동작 | 종료 코드 | 결과 |
|---|---:|---|
| uv --no-config add PyJWT==2.15.1 --no-sync ... | 2 | 실행 계정의 PyPI 소켓 접근 거부(10013). 최초 실패 보존 |
| MCP 브라우저의 공식 files.pythonhosted.org wheel 수신 + Get-FileHash | 성공 | 33,860 bytes, SHA-256 42d59d631f7768a1028a64c7ff581a9bf7519804daf91fc5b6c56e30eec5e193 일치. [출처](boiler-ops-pyjwt-resource.json) |
| uv --no-config pip install --offline --no-deps --python 후보/.venv/Scripts/python.exe --cache-dir 후보/artifacts/feedback-integration/uv-cache 고정wheel | 0 | 실제 PyJWT 2.15.1 설치, 설치 파일 18개를 wheel과 재대조 |
| uv --no-config lock --check --offline --cache-dir artifacts/feedback-integration/uv-cache --python .venv/Scripts/python.exe --no-python-downloads | 0 | 고정 그래프 25개 정합성 |
| uv --no-config pip check --python .venv/Scripts/python.exe --cache-dir artifacts/feedback-integration/uv-cache | 0 | 설치 패키지 23개 호환 |
| python -X utf8 scripts/check-feedback.py | 0 | 실제 HS256·서명/만료·issuer/audience·프로젝트·세션·로그아웃 거부 5개 그룹 |
| python -X utf8 scripts/check-security.py | 0 | 기존 보안 70개 |
| python -X utf8 scripts/check-api-performance.py | 0 | 기존 API/상태/ASGI WebSocket·Kafka 순서 처리 회귀 65개. Kafka 서버는 fixture |
| python -X utf8 scripts/check-operational-reliability.py | 0 | 기존 동시 처리·오류/로그 회귀 20개 |
| python -X utf8 scripts/check-resource-integrity.py | 0 | 기존 무결성/시작 전 포트 검사 11개 |
| node scripts/check-client-env.mjs | 0 | 실제 Vite 빌드·개발 transform의 환경 분리 4개 |
| node frontend/node_modules/typescript/bin/tsc --noEmit -p frontend/tsconfig.json | 0 | 모바일 수정 후 프론트·프록시 타입 |
| frontend에서 node node_modules/vite/bin/vite.js build | 0 | 모바일 수정 후 실제 프로덕션 빌드, 80 modules |
| node --import tsx --test .local/boiler-ops-archive/live-check.ts + Playwright MCP | 0 | 실제 Host HTTP·PyJWT·Hub PostgreSQL·브라우저 업무. 1 test/1 pass/0 fail |
| .local/boiler-ops-archive/check-handoff.ps1 | 0 | 실제 ZIP 응답 해시·자산 크기/해시·공개 댓글·내부 메모 제외 확인 |

실제 통합 로그는 [12-live-validation.log](12-live-validation.log), 서버 검증 결과는 [12-live-integration.json](12-live-integration.json), 브라우저 수치는 [12-browser-integration.json](12-browser-integration.json), ZIP 무결성은 [12-handoff-integrity.json](12-handoff-integrity.json)에 있다. 로그 SHA-256은 70686647BEBAC63535CADD06A5B7C1D6ABB9E20E4237C9FBACCC37C40EAC6106이다. 회귀의 실제 출력은 12-regression-validation.log와 12-dependency-auth-validation.log에 보존한다.

## 실제 확인한 업무와 실패 이력

로그인 전 Widget 0개→호스트 로그인 200→Widget 1개/SDK 1개→화면 부분 수집→접수 201→Admin 로그인 200→담당자 배정/검토 200→공개 댓글/멘션 201·내부 메모 201→진행/반영 200→의뢰자 공개 답변/알림 확인·내부 메모 제외→재요청 200→검토 복귀 200(version 6)→수동 증빙 201→ZIP 200→로그아웃 200/Widget 제거를 실제 확인했다. 비인증 session/token/proxy는 401이다. 아직 만료되지 않은 JWT의 호스트 프록시 재사용도 401이며 Hub 직접 접근의 기존 5분 계약은 200으로 유지된다.

320px 최초 검사에서 스크롤바 폭 때문에 패널 왼쪽이 약 3.2px 잘렸고 host.style.bottom 보정은 내부 fixed 버튼 위치에 적용되지 않았다. SDK 원본을 변경하지 않고 호스트 어댑터에서 패널 폭을 100% 기준으로, 내부 버튼/패널의 bottom을 직접 보정했다. 새 세션의 320×740 검사에서 패널 x=12/right=292.8/top=26/bottom=586, layout/scroll=305이며 AI 버튼과 겹치지 않았다.

초기 로컬 headless 브라우저는 page 생성 단계에서 실패(종료 13/1)했다. MCP 브라우저로 재개했다. 첫 DB 접속은 ECONNREFUSED였고 사용자가 기존 컨테이너를 시작한 뒤 복구됐다. 자동화의 잘못된 로그인 경로/필드/알림 선택자 및 댓글 조회 대기 누락으로 timeout/가시성 검사 실패가 있었다. 첫 통합 세션은 로그아웃 확인 전에 종료 신호가 전달돼 전체 통과로 처리하지 않았다. 실제 경로/DOM 선택자/조회 완료 대기로 고친 새 세션은 위 실제 종료 코드 0을 확인했다. 보안/샌드박스 설정은 완화하지 않았다.

## 남은 경계

- 실제 Kafka·Ollama/예측 모델·운전 CSV를 연결한 전체 회귀는 미실행이다. 합성 호스트 fixture의 실제 브라우저와 ASGI 회귀를 운영 서비스 전체 검증으로 표시하지 않는다. WebSocket은 브라우저에서 데이터 대기/연결 중단 상태였고 WebGL/차트 원본 화면과 DOM 부분 캡처의 완전 일치도 미확인이다.
- 새 프록시는 Vite 개발/preview용이다. 운영 Caddy의 /feedback-api 라우팅·같은 세션 확인·TLS는 미구현/미검증이며 배포하지 않았다. 깨끗한 환경의 uv sync --locked도 미실행이다.
- DockSlate 실행 파일 해시가 기존 기대값과 달라 CLI 실행을 중단했다. 기대값을 덮어쓰지 않았다. 이번 검사에서 사용하지 않는 DockSlate 3개만 실행 대상 검사에서 제외하고 실제 사용 런타임 14,428개·Hub 패키지/도구 6,392개·브라우저 273개·PyJWT 18개는 각각 기존 해시를 대조했다. [변경 관찰값](12-dockslate-integrity-change.json)의 원인은 미확정이다.
- 테스트 입력은 별도 난수 자격/세션·임시 SQLite와 Hub 외부 트랜잭션을 사용했고 마지막에 롤백했다. 기존 파일·데이터·컨테이너·볼륨 삭제/초기화, 운영 환경/인증 설정 변경, 배포·Git 커밋/Push 없음.
- [출시 전 점검](13-release-readiness.md)의 DB 과도 권한·API 자원 제한·백업/복구 등은 미해결이다. 작업 1~10의 기존 Hub 성공 기록을 유지하되 전체 운영 준비 완료로 표시하지 않는다.

## 최종 전달물·재확인

- [별도 BoilerOps 소스 ZIP](boiler-ops-agent-feedback-integration.zip): 5,161,266 bytes, SHA-256 81ffeedb5f4c92b8007a2f7eb138108de7a2ddc35b79650212b131e9694c77b4.
- [초기 패치·적용 오류로 대체됨](boiler-ops-feedback-integration.patch): 2,912,947 bytes, SHA-256 007fc8111b6a4a92a6979907f21a357d15da07baccf02a8c6ba49263e85e9008. [실제 적용을 통과한 v2](boiler-ops-feedback-integration-v2.patch)를 사용한다. [재검증·해결 기록](14-reverification.md).
- [파일별 해시·변경 목록](12-delivery-source-hashes.json): 242개 파일, 원본 대비 추가/수정 67개(생성 문서 미리보기 포함), 삭제 0개. [전달물 검증](12-delivery-artifacts.json).
- .env 실제 파일·가상 환경·node_modules·빌드 결과·wheel·운전 CSV·테스트 SQLite/자격·실행 로그는 전달 ZIP에 포함하지 않았다. 공개 .env.example과 고정 SDK는 포함한다. 원본 ZIP의 기대 해시를 다시 확인하고 최종 ZIP의 모든 멤버 크기/해시를 검사했다. 준비/패키징 명령 .local/boiler-ops-archive/package-candidate.py --stage 및 같은 명령의 패키징 모드는 각각 종료 코드 0이었다.
- 최종 생성 문서 검사: python scripts/build-guide.py 종료 0(106 previews), python scripts/check-pages-seo.py 종료 0(44개 색인 대상·511개 내부 링크).
- npm run test:environment 종료 0(6 tests/6 pass), npm run verify 종료 0(필수 파일 27개 구조 검사). Docker 함수 실패 fixture를 쓰므로 변경된 실제 DockSlate CLI는 실행하지 않았다. npm run check:language도 종료 0이었다.
- 실제 최종 클라이언트 빌드 17개와 전달용 텍스트 205개에서 현재 Hub 서버 비밀값의 일치/인코딩 변형이 발견되지 않았다. [클라이언트](13-final-client-secrets.json), [전달 소스](12-delivery-source-check.json). 값은 출력하지 않았다.
- 전달 소스의 언어 검사 최초 종료 1은 고정 SDK에 포함된 기존 PostCSS의 중국어 로케일 경고 문자열 때문이었다. 직접 작성한 UI/코드/문서는 금지 표기가 없고, 해시가 고정된 타사 SDK의 경고는 별도 관찰 항목으로 보존했다. SDK를 임의 번역/수정하지 않았으며 전체 번들에 해당 문자열이 없다고 주장하지 않는다.
- 최종 TCP 진단은 종료 0이며 PostgreSQL 55432 연결 성공, 기본 Kafka 9092/대체 확인 19092 및 Ollama 11434는 연결 불가였다. 실제 인증 환경 파일의 별도 포트 설정은 열지 않았다. 모델 다운로드·기존 컨테이너 시작/재생성·운전 자료 사용 없이 운영 회귀 제약을 기록한다.

최종 읽기 전용 재확인은 종료 코드 0이었다. 표기 검사 119개 파일/자체 검사 4개·필수 구조 27개를 확인했고, Git/uv 도구 5개와 원본 ZIP/전달물 3개 해시는 일치했다. 원본 BoilerOps git status --short --untracked-files=no는 출력이 없었다. [실제 마지막 검사 출력·종료 상태](12-final-checks.json)를 보존한다.
