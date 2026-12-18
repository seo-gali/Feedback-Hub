# BoilerOps 원본 연동 전 최종 검사 — 2026-11-27

**원본 경로에서 v3 패치의 `git apply --check`가 종료 0으로 통과했다. 실제 패치는 적용하지 않았다.** 수정 대상 8개는 확정된 변경 전 해시와 일치하고 추가 대상 7개는 현재 원본에 없어 파일 경로 충돌이 없다. 사용자 지시에 따라 적용 가능성 검사에서 작업을 종료한다.

**원본 작업 트리 전체 확인은 미완료다.** `git status`는 소유자 검사에서 종료 128이었다. 따라서 기존 변경·스테이징·미추적 파일이 없다고 단정하지 않는다. 소유권·Git 신뢰 설정은 변경하지 않았다. 전체 테스트도 미통과 상태를 유지한다.

기준 문서는 [21번 결과](21-original-integration-ready.md), 산출물은 변경하지 않은 [v3 패치](boiler-ops-feedback-integration-v3.patch)다. 이번 증거는 [소유권·실행 파일 검사](22-git-ownership.json), [원본 검사·파일 비교](22-original-preflight.json), [원본 status 로그](22-original-status.log), [원본 apply 검사 로그](22-original-apply-check.log)에 있다. apply 로그는 출력 없이 종료 0이어서 비어 있다.

## 1. 소유권과 Git 상태

| 항목 | 실제 확인 |
|---|---|
| 원본 경로 | `D:\01_Programming\08_AI\Agent\boiler-ops-agent` |
| 원본 폴더·`.git` 소유자 | `DESKTOP-GKPC8P9\user`, SID 끝자리 `1001` |
| 실행 계정 | `DESKTOP-GKPC8P9\CodexSandboxOffline`, SID 끝자리 `1004` |
| Git 실행 파일 | `2.56.1.windows.1`의 4개 파일. 21번 고정 크기·SHA-256 일치, Authenticode `Valid`, 기록된 서명자 일치 |
| `.git/HEAD` 직접 조회 | `ref: refs/heads/main` |
| 해당 ref의 값 | `36186b58e965cff0bae0e8cbb6191433bcba2cc0`, 21번과 동일 |
| 추적 파일 변경·스테이징·미추적 파일 | Git 소유자 검사로 조회 불가. 깨끗한 작업 트리로 판정하지 않음 |

Git 실행 전에 `Get-FileHash -Algorithm SHA256`, `Get-AuthenticodeSignature`, `Get-Acl`, 현재 Windows 계정/SID를 검사했다. Git 호출 직전에도 네 실행 파일을 재해시했다. 예전 기대 해시나 서명 기록을 덮어쓰지 않았다.

Git의 소유권 차단은 현재 실행 계정과 원본 소유자가 다르기 때문이다. 실제 파일 ACL이 잘못됐다고 판단하거나 Git 실행 파일의 변조 문제와 혼동하지 않았다. `safe.directory`, 소유권·ACL·실행 정책을 변경하지 않았고 다른 계정으로 실행하지 않았다.

## 2. 원본의 실제 패치 검사

실제 실행은 검증된 `C:\Program Files\Git\cmd\git.exe`를 사용했다. 공통 인자는 `--no-pager --no-optional-locks -c core.fsmonitor=false -c core.hooksPath=NUL -c core.autocrlf=false`다. 선택적 잠금·전역 설정 참조를 사용하지 않았으며 신뢰 예외를 주입하지 않았다.

| 원본에서 실행한 명령 | 종료 코드 | 판정 |
|---|---:|---|
| `git -C <원본> status --porcelain=v1 --untracked-files=all` | 128 | `detected dubious ownership`. 추적·미추적 상태 확인 실패 |
| `git -C <원본> apply --check <v3.patch>` | 0 | 원본 작업 파일에 대한 패치 검사 성공. 실제 적용 없음 |
| `node .local/check-original-22.mjs` | 1 | 위 두 명령과 파일 비교를 기록한 도구. status 실패를 유지하므로 종합 종료는 1. apply 검사 실패를 의미하지 않음 |

`apply --check`에는 `--no-index`, `--unsafe-paths`, 신뢰 예외, Git 디렉터리 대체를 사용하지 않았다. 같은 실행 환경에서 status는 차단되고 apply 검사는 성공한 실제 결과를 각각 기록했다. apply 성공을 Git 상태·인덱스 검사 성공으로 확대하지 않는다. `--index`를 사용한 검사는 수행하지 않았다.

패치 SHA-256은 `b0b816424a36452c8f1814f4ddf7a64bac167ec472fb1e10b93bd5d790af521d`, 크기는 135440 bytes다. [21번 변경 전후 목록](21-patch-manifest.json)을 기준으로 다음을 읽기 전용으로 대조했다.

- 수정 대상 8개: 현재 원본 바이트가 모두 `beforeSha256`과 일치한다.
- 추가 대상 7개: 원본에 해당 파일이 없으며 추가 경로 충돌이 없다.
- 비교 가능한 원본 공개 파일 231개: 모두 21번 기준 크기·SHA-256과 일치한다.
- `.git/index`, `.git/config`, `.git/HEAD`, `.git/refs/heads/main`: 명령 전후 크기·수정 시각·변경 시각이 동일하다.

이 결과는 확정 패치 범위에서 현재 작업 파일과의 충돌이 없다는 근거다. 목록 밖의 사용자 파일, 스테이징 상태, 미추적 파일 전체, Git 객체 전체의 무결성은 확인하지 못했다. 원본 환경 파일의 비밀값은 읽거나 출력하지 않았다.

## 3. 실제 적용에 필요한 15개 파일

| 경로 | 구분 | 현재 원본과의 관계 |
|---|---|---|
| `.env.example` | 수정 | 변경 전 해시 일치. 실제 비밀값 없는 설정 예시 |
| `backend/app/main.py` | 수정 | 변경 전 해시 일치. 피드백 라우터 연결 |
| `backend/app/security.py` | 수정 | 변경 전 해시 일치. 피드백 세션 확인 경로 |
| `frontend/vite.config.ts` | 수정 | 변경 전 해시 일치. 로컬 프록시·공개 식별자 설정 |
| `frontend/src/App.tsx` | 수정 | 변경 전 해시 일치. 위젯 연결 |
| `frontend/src/styles.css` | 수정 | 변경 전 해시 일치. 위젯 실패 안내 스타일 |
| `pyproject.toml` | 수정 | 변경 전 해시 일치. 기존 승인 PyJWT 고정 의존성 |
| `uv.lock` | 수정 | 변경 전 해시 일치. PyJWT 대응 lock |
| `backend/app/feedback.py` | 추가 | 원본에 없음. 전용 JWT·호스트 세션 검사 |
| `frontend/feedback-proxy.ts` | 추가 | 원본에 없음. 호스트 세션 검사 프록시 |
| `frontend/src/FeedbackWidget.tsx` | 추가 | 원본에 없음. SDK 마운트·정리·화면 문맥 |
| `frontend/src/feedback-widget.integrity.json` | 추가 | 원본에 없음. SDK SHA-256·SRI |
| `frontend/public/feedback-hub/widget-eeb2851d5be0.iife.js` | 추가 | 원본에 없음. 검증된 SDK 0.1.0 산출물 |
| `scripts/check-feedback.py` | 추가 | 원본에 없음. 격리 인증 검사 |
| `scripts/feedback_browser_fixture.py` | 추가 | 원본에 없음. 브라우저 검증용 서버 자료 |

이번에는 위 파일 어느 것도 원본에 쓰지 않았다. 패치 자체·SDK·의존성·lock도 변경하지 않았다. 환경 변수와 SRI의 확정값은 [21번 적용 준비 절차](21-boiler-ops-apply.md)에 유지한다.

## 4. 통과 범위와 미통과 범위

아래 기능·빌드 결과는 **21번에서 실행한 과거 증거**다. 이번에 원본에서 실행한 테스트로 표시하지 않는다. 기능을 수정하지 않았고 원본 적용 가능성이 확인돼 불필요하게 재실행하지 않았다.

| 실행 대상·증거 | 실제 결과 | 이번 원본 검증과의 구분 |
|---|---|---|
| 원본 공개 소스의 격리 적용본 | `check-feedback.py` 종료 0, ASGI·PyJWT 5개 그룹 | 실제 원본 실행 아님 |
| 같은 격리 적용본 | 기존 `check-security.py` 종료 0, 보안 70개 | 실제 원본 실행 아님 |
| 같은 격리 적용본 프론트 | TypeScript·Vite build 각각 종료 0 | 기존 후보 의존성 재사용. 원본 의존성 설치·빌드 아님 |
| Hub API 선택 회귀 | 종료 0, 인증·댓글·알림·상태 31 tests/31 pass | Hub 검사. BoilerOps 원본 E2E 아님 |
| Hub ZIP 포함 선택 회귀 | 종료 1, 36 tests 중 35 pass·1 fail | PowerShell ZIP 해제 도구 실행 차단 |
| 환경 검사 | 종료 1, 7 tests 중 6 pass·1 fail | Windows setup fixture 실행 차단 |
| lint | 종료 1 | 표기 검사 후 PowerShell 주석 도구 실행 차단 |
| 운영 통합 테스트 | 종료 1 | 지정된 격리 DB가 없어 사전 조건 실패 |
| 전체 `npm test` | 종료 1 | 첫 PowerShell 리소스 검사에서 중단. 후속 전체 실행 미진입 |
| 실제 브라우저 연동 | [20번에서 별도 후보 검증](20-integration-check.md) 성공 | 이번 원본 브라우저·Kafka·AI 회귀는 미실행 |

근거는 [21번 명령·종료 코드](21-command-results.json), [격리 적용본 검사](21-staged-validation.json), [외부 리소스 독립 대조](21-preflight-audit.json)다. 일부 선택 검사의 통과를 전체 테스트 통과로 취급하지 않는다.

## 5. 전체 테스트 미통과 원인 분류

| 현상 | 주 분류 | 근거·남은 판단 |
|---|---|---|
| `npm.ps1`, 리소스 검사·주석 검사·setup·ZIP 해제 `.ps1` 실행 차단 | 테스트 환경 | 현재 정책 `Restricted`. 이전 실제 종료 1 로그와 일치. 테스트/검사 구현의 PowerShell 파일 실행 의존도 관련되지만 앱의 업무 기능 오류로 확인된 것은 아님 |
| DockSlate `docker.exe` 1개 고정 해시 불일치 | 테스트 환경·외부 리소스 상태 | 6395개 중 6394개 일치. 갱신 원인·진위 미확인. 기대값 유지·실행 중단이 정상 보호 동작 |
| Chrome 고정 목록 267개 부재·3개 불일치 | 테스트 환경·외부 리소스 상태 | 273개 중 3개만 일치. 해당 브라우저 실행 전 검증을 통과하지 못함 |
| `OPERATIONAL_TEST_DATABASE` 미지정 | 테스트 설정 | 준비된 격리 DB를 요구하는 보호 조건에서 실패. 임의 DB 생성·권한 변경·기존 데이터 쓰기로 해결하지 않음 |
| 원본 `git status` 종료 128 | 실행 환경·소유권 | 실행 계정과 폴더 소유자가 다름. 전체 npm test 실패와는 별도이며 원본 Git 상태 확인을 막음 |
| 실제 프로젝트 기능 코드 결함 | 확정된 원인 없음 | 선택 API·격리 적용본 검사는 통과했다. 전체 테스트가 미진입·미통과이므로 결함이 없다고 결론 내릴 수 없음 |

현재 전체 npm test의 직접 중단 원인은 첫 `.ps1` 실행 차단이다. DockSlate·Chrome 불일치와 운영 테스트 설정 문제는 별도 대조·선택 실행에서 확인한 독립 제약이다. 모두 이번 전체 실행에서 순차 발생한 오류로 표현하지 않는다. 이번에는 정책·환경·테스트 설정을 수정하거나 전체 테스트를 재실행하지 않았다.

## 6. 실제 원본 적용 전 남는 위험

- 소유자 계정에서 추적·스테이징·미추적 상태를 확인해야 한다. 현재 패치 대상의 내용·경로 충돌은 없지만 저장소 전체의 사용자 변경이 없다는 보장은 없다.
- 이번 확인 후 원본 파일이 바뀌면 패치 해시·8개 변경 전 해시와 원본 `git apply --check`를 다시 확인해야 한다.
- 실제 서버 환경의 서명 비밀·issuer·audience·프로젝트 매핑, 원본 의존성 설치, 원본 적용 후 브라우저·기존 Kafka/AI 회귀는 이번 미실행이다.
- 호스트 로그아웃 즉시 차단은 검증된 피드백 프록시 경로에 적용된다. Hub 직접 호출 JWT는 최대 5분 유효하다. Vite 로컬 프록시 검증을 운영 Caddy·TLS 검증으로 대체하지 않는다.
- 위젯 위치 보정은 고정 SDK 내부 선택자를 사용하므로 SDK를 바꿀 때 다시 확인해야 한다.

원본 적용 가능성 검사는 통과했고, Git 작업 트리 전체 확인과 전체 테스트 통과는 미완료로 남겼다. 실제 패치 적용은 별도의 명시적 지시 후에만 진행한다. 원본 수정·Push·배포·데이터 삭제·소유권 우회·백업 확장은 수행하지 않았다.
