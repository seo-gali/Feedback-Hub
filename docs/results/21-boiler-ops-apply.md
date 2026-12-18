# BoilerOps 원본 적용 준비 절차 — 2026-11-27

이 문서는 다음 작업을 위한 절차다. 이번 작업에서 원본 적용·Git Push·배포는 실행하지 않았다. 검증 근거와 현재 실패는 [21번 결과](21-original-integration-ready.md)를 따른다.

## 적용 전 확인

1. 향후 원본 수정 범위를 별도로 확정한다. 원본 저장소 소유자 계정으로 브랜치·작업 트리·인덱스를 확인한다. Codex 계정의 `dubious ownership` 문제를 전역 신뢰 예외로 우회하지 않는다.
2. Git 실행 파일의 서명·크기·SHA-256을 다시 검증한다. [검증 목록](21-verified-git-files.json)과 다르면 그 버전을 별도로 검증하기 전 실행하지 않는다.
3. 기준 HEAD `36186b58e965cff0bae0e8cbb6191433bcba2cc0`와 [원본 파일별 해시](21-patch-manifest.json)의 `beforeFiles`를 대조한다. HEAD가 같아도 작업 파일·인덱스가 달라질 수 있다. 차이나 사용자 변경이 있으면 멈추고 비교하며 덮어쓰지 않는다.
4. 기존 `.env`·`.env.security`·자료·컨테이너·볼륨을 보존한다. 패치는 공개 설정 예시와 연동 소스·테스트만 포함한다.
5. 아래 패치 해시를 검사한 후 원본 소유자 계정에서 `git apply --check`를 수행한다. 현재 성공한 적용 검사는 원본 공개 소스의 격리 사본에 대한 `--no-index` 검사이며 원본 Git 인덱스 검사와 구분한다.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath 'D:\01_Programming\04_TypeScript\Feedback-Hub\docs\results\boiler-ops-feedback-integration-v3.patch'
git -C 'D:\01_Programming\08_AI\Agent\boiler-ops-agent' -c core.autocrlf=false apply --check 'D:\01_Programming\04_TypeScript\Feedback-Hub\docs\results\boiler-ops-feedback-integration-v3.patch'
```

기대 SHA-256은 `b0b816424a36452c8f1814f4ddf7a64bac167ec472fb1e10b93bd5d790af521d`, 크기는 135440 bytes다. v1/v2 패치나 이전 전달 ZIP을 함께 적용하지 않는다.

## 실제 적용 단계에서 사용할 내용

검사 성공 및 원본 수정 작업 범위 확정 후에만 위 명령의 `--check`를 제거해 적용한다. 자동 커밋·푸시·배포는 포함하지 않는다. 적용 후 [manifest](21-patch-manifest.json)의 `changes`에 있는 15개 경로와 `afterSha256`을 대조하고 예상 밖 변경이 없는지 확인한다.

| 설정 | 값·취급 |
|---|---|
| `FEEDBACK_INTEGRATION_SECRET_BOILEROPS` | 실제 호스트·Hub 서버에서 일치하는 32자 이상의 비밀. 예시 파일은 공백. 채팅·브라우저·로그에 출력 금지 |
| `FEEDBACK_PROJECT_KEY` | `boiler-ops-agent` |
| `FEEDBACK_TOKEN_ISSUER` | `boiler-ops-agent` |
| `FEEDBACK_TOKEN_AUDIENCE` | `feedback-hub` |
| `FEEDBACK_HUB_PORT` | 로컬 검증 기준 `4000` |

실제 환경 파일은 복사하거나 패치에 넣지 않는다. `VITE_` 등 공개 접두어로 비밀을 주입하지 않는다. Hub의 프로젝트 연동 매핑과 호스트 식별자가 일치해야 한다. 기존 호스트 인증·Kafka 접속 설정을 대체하지 않는다.

의존성 추가는 기존 승인 범위의 `PyJWT==2.15.1`뿐이다. `uv.lock`의 wheel SHA-256 `42d59d631f7768a1028a64c7ff581a9bf7519804daf91fc5b6c56e30eec5e193`을 사용 전 대조한다. 원본의 의존성 설치는 이번에 수행하지 않았다.

SDK는 버전 `0.1.0`, 경로 `/feedback-hub/widget-eeb2851d5be0.iife.js`, SHA-256 `eeb2851d5be088574a33e5691a18e747a490bb1b825a63f994213d54605aca35`다. metadata의 SRI는 `sha384-Avhvzx7yX2VTcX0HkkrYveONoLq0UOhPJho5KRWieNp6cJomRFxTsAglfN4d8ars`와 일치해야 한다. 이전 SDK 자산 삭제는 필요하지 않다.

## 적용 후 별도 검증

원본에서 인증 검사 `python scripts/check-feedback.py`, 기존 `python scripts/check-security.py`, 프론트 TypeScript 검사·빌드를 실행한다. 실제 브라우저에서 로그인 전 접근, 로그인 후 마운트·화면 문맥, 댓글 재전송, 로그아웃 후 기존 JWT의 호스트 프록시 차단을 확인한다. 기존 API·WebSocket·Kafka·AI 회귀는 실제 연결을 사용한 검사와 합성 검사로 구분해 기록한다.

Vite 개발·preview 프록시 검증을 운영 Caddy·TLS 검증으로 확대하지 않는다. Hub를 직접 호출한 JWT는 최대 5분 유효하며 호스트 로그아웃의 즉시 차단은 검증된 호스트 프록시 경로에 적용된다. 실제 운영 공개 경로는 배포 준비 단계에서 따로 확인해야 한다.

전체 `npm test`는 PowerShell 실행 정책·DockSlate/Chrome 리소스 검증·운영 테스트용 격리 DB 조건이 충족되기 전 통과로 표시하지 않는다. 기존 성공 백업과 이번 연동 준비의 완료 여부는 구분한다.
