# Feedback Hub 작업 인수인계

작성 기준일 2026-12-19 · 로컬 개발 및 연동 검증 단계

## 다음 담당자가 먼저 할 일

**Node 26.15.1에서 전체 검증 34단계와 별도 DB 권한 테스트 5건이 통과했다.** [검증 근거와 재현 방법](docs/results/30-node26-verification.md)을 참고한다. 운영 배포는 보류 상태다.

프로젝트 기준은 **Node 26**이다. 2026-12-18 사용자 승인으로 Node 24에서 26.15.1로 전환했다([ADR 0005](docs/decisions/0005-node-26-runtime.md)). 사용자가 별도로 승인하기 전에는 프로젝트 요구 버전, 도구 해시, 보안 정책을 변경하지 않는다.

## 어떤 프로젝트인가

Feedback Hub는 웹·데스크톱·CLI·AI 프로젝트의 개발 활동과 사용자 피드백을 한 화면에서 관리한다. 웹은 Widget으로, 네이티브 프로그램은 REST API로 접수한다. 두 경로 모두 같은 보드에서 댓글, 멘션, 알림, 담당자, 상태, ZIP 내보내기를 사용한다.

| 위치 | 역할 |
|---|---|
| `apps/api` | TypeScript, Express 5, PostgreSQL 18.6. 세션·외부 JWT 검증, 프로젝트 접근 제어, 업무 API |
| `apps/admin` | React/Vite 기반 프로젝트 대시보드와 피드백 보드 |
| `packages/widget` | Web Components와 Shadow DOM 기반 웹 피드백 수집 |
| `packages/contracts` | 공통 데이터 형식과 검증 규칙 |
| `scripts`, `tests` | 검증 자동화, 백업, Codex 연동, API·브라우저 검사 |

## 구현과 검증 현황

| 분야 | 확인한 범위 | 남은 확인 |
|---|---|---|
| 기본 기능 | 작업 1~10 완료 보고. 관리자 로그인·로그아웃, 프로젝트 격리, 피드백 처리와 첨부 흐름 검증 기록 보유 | 최신 코드 전체 회귀 |
| 운영 안정성 | IP당 60초 300회, 프로젝트와 사용자 조합당 60초 120회, 프로젝트당 2 GiB, 댓글 중복 방지. DB 실행·관리 역할 분리 | 운영 부하와 실제 배포·롤백 |
| 프로젝트 통합 | 유형·기술 스택·저장소·개발 PC·경로·AI 도구 관리, 활동 수집 API, 네이티브 접수 구현. 12월 8일 격리 DB와 Chrome에서 실제 Codex 기록 및 컴파일한 Rust 예제로 E2E 통과 | 이후 API 구조 변경에 대한 Codex·Rust 재검증 |
| API 구조 정리 | 프로젝트 조회, 피드백 접근, 첨부 저장, 알림 기록 분리. Admin 알림 메뉴 위치 수정. 동시 수정 요청에서 200과 409가 각각 한 건 발생하고 성공한 변경만 검색됨 | Node 26에서 기본 빌드·원래 ZIP 검사 통과 |
| 반복 작업 자동화 | 명령 10개와 AGENTS.md 실행 순서 추가. CLI E2E 1/1, 격리 PostgreSQL 마이그레이션 001~005와 실행 권한, 임시 API·Admin 응답 확인 | pnpm 별칭 직접 실행. 토큰 절감률 87%는 미측정 추정치 |

**과거 통과 기록의 한계** — 프로젝트 통합 당시 기존 회귀는 63건 중 58건 통과했다. PowerShell ZIP 읽기 스크립트가 차단됐다. 이후 API 구조 변경 때 격리 사본에서 대체 ZIP 판독기로 실행한 묶음은 18건 중 17건 통과했다. 한글 파일명 추출이 실패했고 별도 .NET 대조는 통과했다. 원래 검사 성공으로 합산하지 않는다.

## 다음 작업 순서

1. 검증을 다시 실행할 경우 [30번 기록](docs/results/30-node26-verification.md)에 따라 기존 전용 DB의 임시 권한과 환경 변수를 준비한다. 새 DB를 매번 만들지 않는다.
2. Chrome 159.0.8154.110으로 전환되면 무결성을 먼저 확인한다. 실제 브라우저 검증은 159.0.8154.59에서 수행했다.
3. 실제 Codex 세션과 Rust 예제의 재검증은 26번 절차로 별도 진행한다. 운영 배포 및 롤백은 별도 승인 대상이다.

## 실행 방법

저장소 루트에서 실행한다. 기존 작업을 이어받을 때 `context --start`를 사용하면 비교 기준이 바뀌므로 `context`로 시작한다. 현재 작업 폴더에는 `.git`이 없다. 변경 수는 로컬 파일 해시 비교 결과이며 커밋·푸시 상태를 알 수 없다.

```powershell
pnpm context
pnpm doctor
pnpm integrity
```

격리 환경 자체를 확인할 때는 아래에서 **하나만 선택**한다. DB만 확인하면 첫 번째, DB와 서버를 함께 확인하면 두 번째다. 기본 포트 확인에는 `pnpm dev:check`를 사용한다.

```powershell
pnpm env:test
pnpm dev:check --start
```

수정 후에는 `pnpm verify:changed --plan`으로 범위를 확인하고 `pnpm verify:changed`를 실행한다. 실패 원인을 수정한 뒤 `pnpm verify:retry`를 사용한다. 동일 검사가 세 번 실패하면 중단하고 근거를 남긴다. 정식 전체 검증과 결과 확인은 다음 순서다.

```powershell
node scripts/workflow.mjs verify
node scripts/workflow.mjs diagnose --verify
node scripts/workflow.mjs report --verify
node scripts/workflow.mjs clean:temp
```

보고서 생성 성공은 검사 통과를 보장하지 않는다. `clean:temp`는 인수 없이 목록만 표시한다. 최근 전체 검증 원본은 `.local/workflow/verify-2026-12-18T10-44-55.235Z-1ed1f4ac-26a2-42f5-8833-9f0e0baabb9d.json`이다. CLI E2E 증거는 `.local/workflow/cli-e2e-20261214.txt`에 있다. 두 파일은 로컬 전용이다.

## 테스트의 디스크 쓰기와 실행 시간

일반 인증·피드백 테스트는 기존 DB 연결에서 트랜잭션과 저장점을 사용한 뒤 롤백한다. `tests/helpers/isolated-api.ts`와 `tests/auth.test.ts`에서 확인했다. 롤백해도 DB 쓰기는 발생한다. 별도 `tests/project-integration.e2e.test.ts`는 실행마다 새 DB와 역할을 만든다. 해당 코드에는 삭제 단계가 없어 같은 클러스터를 계속 사용할 경우 잔여 여부를 확인해야 한다.

`AGENTS.md`와 `scripts/workflow-local.mjs`에 중복 초기화 방지와 도구 캐시 재사용을 반영했다. `env:test`와 `dev:check --start`는 같은 도구 캐시를 공유하고, 실행 직전 파일 1,535개의 SHA-256과 크기를 다시 확인한다. 최초 추출량은 135,254,178바이트(약 129 MiB)다. 캐시를 재사용하면 도구 압축 해제는 생략한다. DB 초기화·로그·사본 쓰기는 여전히 발생한다. 정식 `verify`에서는 두 명령을 자동 호출하지 않는다.

기존 성공 기록에서 패키지 해시 검사를 제외한 격리 단계는 DB만 26.1초, 서버 포함 29.2초였다. 각 1회 기록으로 속도 효과를 추정할 수 없다. 실제 SSD 물리 쓰기량과 수명 영향은 측정하지 않았다. 변경 후 결과는 [누적 구현 결과](docs/results/01-implementation.md)에 기록한다.

## PostgreSQL 18 전환 결과

Hub의 기본 DB는 `feedback-hub18-postgres-1`의 `127.0.0.1:55433`이다. 17 원본은 연결 0건 확인 후 정상 중지했으며 볼륨과 백업을 보존했다. 17 컨테이너와 이미지를 제거해 Docker 이미지 사용량이 약 424 MB 줄었다. Docker가 보고한 2.324 GB 회수는 미사용 빌드 캐시에서 나온 수치다.

기존 16개 테이블의 행 수와 해시를 대조하고 18에 005를 적용했다. 18 독립 복원본에서 API·Chrome 회귀 57/57 통과. 기본 연결 전환 후 관리자 로그인·프로젝트 조회·로그아웃과 기존 세션 거부도 통과했다. [상세 근거](docs/results/29-docker-storage.md)를 참고한다. 17은 004까지만 적용된 이전 시점이므로 새 데이터 대조와 앱 호환성 확인 없이 복귀하지 않는다. `env:test`와 `dev:check --start`는 여전히 17 호환성 검사다.

12월 18일 Windows 관리 파이프가 없을 때도 DockSlate WSL 소켓으로 백업과 독립 복원이 성공했다. 17개 테이블의 스키마·데이터 일치, 첨부는 0건이다. 백업 복원 DB의 이름과 권한은 운영 제한 테스트의 전용 DB 요구사항과 다르다. 이 DB를 검증 변수에 임의 지정하지 않는다.

## 별도 승인 전 보류할 일

- **BoilerOps Agent** — 15개 파일의 v3 패치는 원본에서 `git apply --check` 종료 0이었다. `git status`는 소유권 검사로 종료 128이어서 전체 변경·미추적 파일 상태는 미확인이다. 소유권 검사 우회, 원본 수정과 패치 적용은 하지 않는다.
- **백업** — 로컬 백업·무결성·격리 복원 검증 결과를 유지한다. 외부 경로는 미설정이며 예약과 30일 보존 삭제는 비활성이다. 운영 준비 전에는 외부 경로를 요청하거나 백업 인프라를 확장하지 않는다.
- **변경 제한** — Git Push, 배포, 기존 DB·첨부·백업 삭제, 인증·DB 구조 변경은 진행하지 않는다. 외부 리소스는 기록한 해시로 실행 직전 확인한다. JS/TS 패키지 관리는 pnpm만 사용한다. 새 테스트는 E2E로만 추가한다.
- **정보 보호** — 비밀번호, 토큰, 접속 문자열, HTTP 본문과 실제 Codex 대화 기록을 공유하지 않는다. AI 활동 연동은 확인된 메타데이터만 사용한다.

## 저장소에서 참고할 문서

- [작업 규칙](AGENTS.md) · [기획서](.project/plan.md) · [아키텍처 그림](docs/architecture/index.html)
- [누적 구현 결과](docs/results/01-implementation.md) · [격리 DB와 운영 제한](docs/results/18-operational-stability.md) · [백업 보류 상태](docs/results/19-scheduled-backups.md)
- [BoilerOps 원본 사전 점검](docs/results/22-original-preflight.md) · [Codex·Rust 재현 절차](docs/results/26-project-integration.md)
- [API 구조 변경과 검증 한계](docs/results/27-api-architecture.md) · [자동화 명령 10개](docs/results/28-workflow-shortcuts.md)

## ChatGPT에 전달할 요청

> 30번 결과를 기준으로 로컬 전체 검증과 별도 연동·운영 검증을 구분해 주세요. 승인되지 않은 배포와 원본 적용은 진행하지 마세요.
