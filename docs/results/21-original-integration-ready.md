# BoilerOps 원본 연동 적용 준비 — 2026-11-27

연동에 필요한 15개 파일의 [v3 패치](boiler-ops-feedback-integration-v3.patch)를 확정했다. 원본의 공개 소스 사본에 실제 적용한 뒤 인증·보안 검사와 타입·프론트 빌드가 통과했다. 원본 저장소는 수정하지 않았다. 원본 적용, Git Push, 배포는 별도 작업이다. 신규 기능 개발과 백업 인프라 확장은 수행하지 않았다.

전체 `npm test`는 실패 상태다. DockSlate 불일치 외에도 PowerShell 실행 정책, Chrome 리소스 변경, 운영 통합 테스트의 사전 준비가 각각 독립적인 제약이다. 이전 [20번 실제 브라우저 연동 결과](20-integration-check.md)는 유지하며 이번 검사로 전체 E2E 성공을 주장하지 않는다.

## 1. Git 실행 파일과 저장소 커밋 구분

| 대상 | 이전 기록 | 현재 확인 |
|---|---|---|
| Git 실행 파일 버전 | `2.56.0.windows.4` | `2.56.1.windows.1` |
| `cmd/git.exe`, `bin/git.exe` SHA-256 | `20d0dde30a65afb6e5810a883700a94dcd77fbf3b44b32868d45bf7c9b30137c` | `177bc8a9af84fa3a400c694c975fda731d048279c074e1a93947ce8b067ebb48` |
| `ucrt64/bin/git.exe`, `ucrt64/libexec/git-core/git.exe` SHA-256 | `9c75f3f41eb5686bacde4b7c4fdfcd7970e8b699ee05c8d7a0cc9c8a7ddaffe8` | `9bf8ee81d79f38a11eaf7799499a634c46a718e009a4a9b2b20b115804643302` |
| 원본 `.git/HEAD`가 가리키는 커밋 | `36186b58e965cff0bae0e8cbb6191433bcba2cc0` | 같은 값 |

바뀐 SHA-256은 실행 파일의 해시다. HEAD 값은 저장소 커밋 식별자다. 두 값을 혼동하지 않았다. 원본 경로는 `D:\01_Programming\08_AI\Agent\boiler-ops-agent`다.

실행 전에 `Get-FileHash -Algorithm SHA256`, 파일 크기·버전, `Get-AuthenticodeSignature`를 확인했다. 네 실행 파일 모두 서명 상태가 `Valid`였고 서명자는 `Johannes Schindelin`이었다. [관찰 기록](21-installed-git-observation.json)과 별도 [새 버전 검증 목록](21-verified-git-files.json)에 남겼다. 이후 Git 호출 직전마다 크기·SHA-256을 다시 대조했다. 기존 `boiler-ops-tool-hashes.json`은 보존했다.

[Git for Windows 공식 릴리스](https://github.com/git-for-windows/git/releases/tag/v2.56.1.windows.1)에서 버전과 배포 체크섬을 확인했다. 공식 MinGit 압축 파일 수신은 연결 실패로 끝나 실제 파일을 받지 못했다. [수신 시도 기록](21-git-resource.json). 따라서 공식 압축 파일과 설치본의 바이트 대조까지 했다고 표시하지 않는다. 이번 실행 판단의 근거는 설치된 네 실행 파일의 유효한 Authenticode 서명과 버전·해시 검사다. 설치 변경의 시점·주체, Git 전체 DLL과 저장소 객체 전체의 무결성은 확인하지 않았다.

검증 후 원본 `git status --porcelain=v1 --untracked-files=no`는 종료 128이었다. 원본 소유자와 Codex 실행 계정이 달라 `dubious ownership` 검사에서 차단됐다. `safe.directory` 예외를 추가하지 않았다. HEAD를 직접 읽고 공개 파일을 비교했지만 원본 작업 트리·인덱스가 깨끗하다고 단정하지 않는다. 실제 적용 전에 소유자 계정에서 별도 확인해야 한다.

## 2. 후보와 원본 비교 및 패치 범위

[비교 기록](21-original-comparison.json)은 기존 전달 목록과 새 SDK의 총 243개 후보 경로를 대상으로 한다. 차이는 112개이며 82개는 CRLF/LF 차이뿐이다. 의미 있는 차이 30개 중 연동에 필요한 15개만 패치에 포함했다. 원본 공개 소스 231개는 사용자 제공 ZIP의 내용과 줄바꿈을 제외하고 일치했다. 원본 전체 비공개 설정이나 Git 이력을 비교한 결과로 확대하지 않는다.

| 구분 | 포함 파일 | 역할 |
|---|---|---|
| 서버 | `backend/app/feedback.py`, `main.py`, `security.py` | 기존 호스트 세션 검증, 피드백 전용 JWT 발급·세션 재검증, 라우터 연결 |
| 프론트 연결 | `frontend/feedback-proxy.ts`, `vite.config.ts` | 같은 출처 피드백 프록시·호스트 세션 검사. 기존 API·WebSocket 경로 유지 |
| 화면 | `frontend/src/App.tsx`, `FeedbackWidget.tsx`, `styles.css` | 로그인 생명주기와 현재 화면 정보 연결, SDK 로딩 실패·재시도 표시 |
| SDK | `frontend/src/feedback-widget.integrity.json`, `frontend/public/feedback-hub/widget-eeb2851d5be0.iife.js` | 현재 검증된 SDK 자산과 SRI |
| 설정·의존성 | `.env.example`, `pyproject.toml`, `uv.lock` | 비밀 없는 설정 예시와 기존 승인된 PyJWT 고정 의존성 |
| 검증 | `scripts/check-feedback.py`, `scripts/feedback_browser_fixture.py` | 격리 인증 검사와 테스트용 브라우저 서버 자료 |

총 8개 수정·7개 추가이며 삭제 파일은 없다. 수정 8개 파일의 기존 CRLF를 유지했다. 과거 SDK `widget.iife.js`, 후보의 기획·결과 문서, 생성된 안내 HTML·sitemap, `scripts/build-guide.py`는 제외했다. 기존 Kafka·AI·모니터링·업무 데이터 처리 구현은 패치에 포함하지 않았다.

SDK의 패키지 버전은 이전과 같은 `0.1.0`이다. 버전 문자열만으로 동일 산출물이라고 판단하지 않았다.

| 항목 | 확정값 |
|---|---|
| 새 SDK 경로 | `/feedback-hub/widget-eeb2851d5be0.iife.js` |
| 크기 | 110789 bytes |
| SHA-256 | `eeb2851d5be088574a33e5691a18e747a490bb1b825a63f994213d54605aca35` |
| SRI | `sha384-Avhvzx7yX2VTcX0HkkrYveONoLq0UOhPJho5KRWieNp6cJomRFxTsAglfN4d8ars` |
| 이전 SDK SHA-256 | `60433a2f48ac6697e5d5701ab8351ea4da4847218fe7922c4ae0d3a3ce5c8209` |

환경 예시는 `FEEDBACK_INTEGRATION_SECRET_BOILEROPS=` 공백, `FEEDBACK_PROJECT_KEY=boiler-ops-agent`, `FEEDBACK_TOKEN_ISSUER=boiler-ops-agent`, `FEEDBACK_TOKEN_AUDIENCE=feedback-hub`, `FEEDBACK_HUB_PORT=4000`만 추가한다. 서버 비밀은 브라우저 define에 포함하지 않는다. 실제 `.env`·`.env.security`는 패치에 없다.

의존성 차이는 기존 승인된 `PyJWT==2.15.1`과 대응 lock 항목뿐이다. wheel SHA-256은 `42d59d631f7768a1028a64c7ff581a9bf7519804daf91fc5b6c56e30eec5e193`이다. 이번 작업에서 패키지 설치·버전 변경은 하지 않았다.

## 3. 패치 적용 및 실제 검증

- 패치: `boiler-ops-feedback-integration-v3.patch`, 135440 bytes.
- SHA-256: `b0b816424a36452c8f1814f4ddf7a64bac167ec472fb1e10b93bd5d790af521d`.
- [파일별 변경 전후 해시](21-patch-manifest.json), [적용 검사](21-patch-application.json), [적용본 검사](21-staged-validation.json).
- 격리 적용 경로: `.local/original-apply-21-f89822be6fa1/applied`. 원본 공개 소스의 실제 바이트를 복사하고 패치로만 변경했다.

아래 Git 명령은 검증된 Git으로 위 격리 경로에서 실행했다. 호출 시 hooks·fsmonitor·줄바꿈 자동 변환을 비활성화하고 선택적 잠금과 전역 설정 참조를 사용하지 않았다. 원본 소유자 검사에 대한 예외는 추가하지 않았다.

| 실행 명령·범위 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `node .local/boiler-ops-archive/verify-browser.mjs --node-only` | 0 | 이번에 사용한 Node 의존 리소스 6392개 일치. 사용하지 않은 DockSlate 3개는 이 선택 검사 범위 밖 |
| `node .local/boiler-ops-archive/verify-runtime.mjs` | 0 | 기존 Python·호스트 프론트 런타임 리소스 14428개 일치 |
| `node .local/compare-original-21.mjs` | 0 | 후보 비교 성공. 내부 원본 `git status` 종료 128은 미검증으로 별도 기록 |
| `python -X utf8 .local/prepare-original-patch-21.py` | 0 | ZIP 재해시, 원본 공개 231개 확인, 15개 패치 작성 |
| `git apply --check --no-index <v3.patch>` | 0 | 원본 공개 소스 사본에 적용 가능 |
| `git apply --no-index <v3.patch>` | 0 | 격리 사본에 실제 적용 |
| `git apply --reverse --check --no-index <v3.patch>` | 0 | 적용본에서 역방향 검사 가능. 실제 역적용·삭제 없음 |
| 적용 후 파일 해시 검사 | 0 | 적용본 238개 예상 바이트 일치·원본 231개 불변 |
| `python -X utf8 scripts/check-feedback.py` | 0 | 실제 ASGI·PyJWT 5개 그룹. 비인증·미설정·서명/만료/발급자/대상/프로젝트/세션 위조·로그아웃 후 토큰 거부 |
| `python -X utf8 scripts/check-security.py` | 0 | 기존 보안 검사 70개 통과 |
| `node <기존 typescript/bin/tsc> --noEmit -p tsconfig.json` | 0 | 적용본 프론트 타입 검사 |
| `node <기존 vite/bin/vite.js> build` | 0 | 적용본 프론트 빌드. 비밀 없는 예시 환경 사용 |
| `node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts` | 0 | 기존 Hub API 31 tests/31 pass. DB 테스트 트랜잭션 롤백 |
| 전체 `tests/*.ts`의 strict NodeNext/ES2022 타입 검사 | 0 | 타입 검사만 통과. 실행 성공으로 간주하지 않음 |

Python과 프론트 빌드는 적용 사본을 작업 디렉터리로 사용했다. 검증된 기존 후보의 Python 실행 환경과 프론트 의존성을 재사용했으며 설치하지 않았다. 실행 경로와 인자는 [적용본 명령 기록](21-staged-validation.json)에 있다. 원본 231개·적용본 238개는 검사 후에도 해시가 일치했다.

마지막 `node .local/final-proof-21.mjs`는 종료 0이었다. [최종 파일·SDK·문서 검사](21-final-validation.json)에서 패치 고정 해시, 원본/적용본 전체 대상 파일, SDK SHA-256/SRI, 기존 해시 목록 보존, 문서의 한국어 표기와 로컬 링크를 대조했다. [최종 도구·실행 정책 재확인](21-final-tool-check.json)에서도 Git 네 파일의 서명과 해시는 동일했다.

## 4. 전체 테스트 실패 분리

현재 `Get-ExecutionPolicy`는 `Restricted`, 다섯 범위 설정은 모두 `Undefined`였다. 정책을 변경하거나 우회 옵션을 사용하지 않았다. PowerShell이 해석한 `npm.ps1`은 실행 자체가 차단됐다. 그때 셸 래퍼의 종료 0은 npm 성공 코드가 아니므로 테스트 결과로 사용하지 않았다. 이후 검증은 기존 Node와 npm의 JS 진입점을 직접 사용해 실제 자식 종료 코드를 확인했다. [npm 진입점 기록](21-npm-cli-resource.json).

| 실행·독립 검사 | 종료 코드 | 실패 지점·확인 범위 |
|---|---:|---|
| `node <npm/bin/npm-cli.js> test` | 1 | 첫 외부 리소스 검사기의 `.ps1` 실행이 정책에 차단. 해시 비교와 후속 테스트에 도달하지 못함 |
| `node .local/audit-preflight-21.mjs` | 1 | 기존 목록을 읽기 전용으로 독립 대조. 일반 리소스 6395개 중 6394개 일치·DockSlate `docker.exe` 1개 불일치 |
| 같은 독립 대조의 Chrome 목록 | 위 검사에 포함 | 273개 중 3개 일치·267개 없음·3개 해시/크기 불일치. 해당 브라우저를 실행하지 않음 |
| `node <npm/bin/npm-cli.js> run lint` | 1 | 표기 검사 통과 후 `comment-tokens.ps1` 실행 차단. 주석 lint 전체 통과 아님 |
| `node <npm/bin/npm-cli.js> run test:environment` | 1 | 7 tests 중 6 pass·1 fail. Windows setup fixture의 `.ps1` 실행 차단 |
| 인증·댓글·알림·스냅샷·상태·ZIP 선택 회귀 | 1 | 36 tests 중 35 pass·1 fail. `read-zip.ps1` 실행 차단으로 ZIP 표준 해제 실패 |
| `node --import tsx --test tests/operational.test.ts` | 1 | `OPERATIONAL_TEST_DATABASE` 미지정 사전 조건에서 실패. 새 DB 생성·권한 부여·운영 데이터 쓰기는 하지 않음 |

DockSlate 기대 SHA-256은 `7f57284751503ccb11be770d8f716f6c1bd60d8ad460959bc8bfffe50614a932`, 관찰값은 `d5d3baeef0e96be69bd2e3886160591e9621167878dc8880364a04e6ffa829b6`이다. 이 파일의 갱신 원인과 진위는 이번에 확인하지 않았다. 기존 기대값을 덮어쓰거나 실행하지 않았다. [전체 리소스 실패 목록](21-preflight-audit.json).

명령별 로그는 `21-npm-test.log`, `21-preflight-audit.log`, `21-lint.log`, `21-environment.log`, `21-hub-api.log`, `21-operational-prerequisite.log`에 남겼다. 성공한 31개 API는 `21-api-only.log`, 적용본은 `21-staged-host-*.log`에 있다. 과거 운영 통합·ZIP·실제 브라우저 검증의 성공 기록은 유지하지만 오늘 전체 테스트 통과로 대체하지 않는다.

최초 비교 도구는 PowerShell JSON의 배열 포장 형태를 잘못 해석해 종료 1이었다. `.resources.value`로 수정한 뒤 종료 0으로 재검증했고 실패 로그 `21-compare-original-first.log`를 보존했다. 공식 Git 압축 파일 다운로드 실패도 해결 완료로 처리하지 않았다.

## 5. 다음 작업의 경계

[원본 적용 준비 절차](21-boiler-ops-apply.md)를 작성했다. 이번 완료 범위는 검증된 패치 확정과 환경 실패 분리다. 원본 소유자 계정의 작업 트리·인덱스 확인, 실제 원본 적용 후 브라우저·기존 Kafka/AI 회귀, 운영 프록시/Caddy·TLS·배포·롤백은 별도다. 고정 SDK 내부 선택자를 사용하는 위젯 위치 보정은 SDK를 교체할 때 재확인이 필요하다.

백업은 [19번 현 단계 종료](19-scheduled-backups.md)를 유지한다. 외부 경로 미설정·예약 비활성·자동 삭제 비활성이며 DB·첨부·기존 백업·이전 전달물은 보존했다. 비밀값을 패치·결과 문서에 추가하지 않았다.

## 후속 원본 검사 — 2026-11-27

[22번 최종 검사](22-original-preflight.md)에서 원본 경로의 `git apply --check`가 종료 0으로 통과했다. 수정 대상 8개는 변경 전 해시와 일치하고 추가 7개는 경로 충돌이 없었다. 실제 적용은 하지 않았다. `git status --untracked-files=all`은 여전히 소유자 검사로 종료 128이므로 기존 변경·스테이징·미추적 파일 전체 확인은 미완료다. 이 후속 결과로 격리 사본 검증과 원본 검사를 구분하며 전체 테스트 미통과 상태는 유지한다.
