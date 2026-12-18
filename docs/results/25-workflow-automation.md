# 수정·배포 검증 자동화 — 2026-12-06

`scripts/workflow.mjs`에 Hub 검증, BoilerOps 적용 전 검사, 배포 후보 대조, 반영 직후 서비스 점검을 연결했다. `AGENTS.md` 6절에 명령과 순서, 입력값을 기록했다. JS/TS 패키지 설치와 lock 파일 변경은 수행하지 않았다. 새 진입점은 이미 설치된 도구를 직접 실행한다.

## 실제 검증

| 실행 명령 | 종료 코드 | 결과 |
| --- | --- | --- |
| `node --check <변경된 스크립트 5개>` / `node scripts/workflow.mjs --help` | 각각 0 | 구문과 CLI 안내 확인 |
| `node scripts/verify-scaffold.mjs` | 0 | 구조 확인 27개 |
| `node scripts/check-source-language.mjs` | 0 | 표기 검사 및 자체 검사 4개 통과 |
| `node scripts/check-comments.mjs` | 1 | `comment-tokens.ps1` 실행 정책으로 `UnauthorizedAccess` |
| `node scripts/workflow.mjs verify` / `node scripts/test-all.mjs` | 각각 1 | 일반 리소스 6,395개 중 DockSlate `docker.exe` 1개 불일치. 고정 Chrome 273개 중 268개 누락, 3개 불일치. `OPERATIONAL_TEST_DATABASE` 미지정. 빌드·API·Playwright 업무 회귀 미실행 |
| `node scripts/workflow.mjs boilerops <21번 원본 경로> packages/widget/dist/widget.iife.js` | 1 | v3 패치와 SDK의 SHA-256·SRI 일치. 이 환경에서 원본 경로를 찾지 못해 Git 상태·원본 패치 검사 미실행 |
| `node scripts/workflow.mjs release <실패한 verify 결과>` | 1 | 실패한 검증을 배포 후보 근거로 사용할 수 없음을 확인 |
| `node docs/results/25-workflow-replay.mjs` | 0 | 격리 Git 사본에서 실제 `git apply --check` 통과, 대상 파일 수정 시 차단. 합성 검증 기록으로 산출물 일치·변조 차단 확인. 로컬 테스트 HTTP 서버에서 health·로그인·권한·접수·로그아웃 및 권한 실패 판정 확인 |

서비스 점검 재현에서는 같은 제출 UUID의 첫 요청이 201, 재전송이 200이며 테스트 기록은 한 건이었다. 비소속 프로젝트에 200을 돌려주는 결함을 재현하자 접수를 건너뛰고 로그아웃한 뒤 전체 점검을 종료 1로 표시했다. 비밀번호·세션 값은 명령 출력과 결과에 포함되지 않았다. PostgreSQL 55432 TCP 접속은 별도 확인에서 실패했다. 실제 Hub·운영 배포·롤백은 이번 검증 범위에 포함되지 않았다.

## 변경 파일과 검증 자료

- `AGENTS.md`, `scripts/workflow.mjs`, `scripts/workflow-hub.mjs`, `scripts/workflow-targets.mjs`, `scripts/test-all.mjs`
- [재현 명령](25-workflow-replay.mjs), [단계별 증거](25-workflow-evidence.json)
- 기존 Node 24.22.1 실행 파일의 SHA-256과 [Git 실행 파일 기준선](21-verified-git-files.json), 재현에 사용한 v3 패치·SDK·공개 원본 사본의 변경 전 파일 해시를 사용 전에 대조했다. 신규 외부 리소스 수신 없음.
- 격리 Git 사본 및 이번 검증이 생성한 임시 보고서는 결과를 보존한 뒤 정리했다.
