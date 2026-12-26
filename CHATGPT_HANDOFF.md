# Feedback Hub 작업 인수인계 (Codex)

2026-12-26 기준 · `main` · 코드 기준 커밋 `94390c0` · 로컬 검증 단계, 운영 배포 없음

**먼저 할 일은 `boiler-ops-agent`를 실제로 띄워 새 위젯으로 접수가 되는지 확인하는 것이다.** 그다음 이 저장소의 커밋 여부를 사용자에게 묻는다.

## 1. 현재 상태

| 대상 | 상태 | 남은 일 |
|---|---|---|
| Feedback Hub | 화면과 코드 구조 개편, 연동 스킬 추가 후 푸시. `pnpm verify:full` 37/37 | 5절의 미확인 항목 |
| `defect-relay` | 연동 코드 적용, Hub DB 등록, 로컬 커밋 `c6ec79a`. 원격 저장소 없음 | 없음 |
| `boiler-ops-agent` | 기존 v4 연동 유지, 위젯만 교체. **미커밋** | 실제 화면 확인, 사용자 확인 후 커밋 |

두 프로젝트는 `D:\01_Programming\04_AI\07_AX` 아래에 있다. 예전 문서의 BoilerOps 경로는 맞지 않는다.

## 2. 이번에 바뀐 것

- **구조:** API, Admin, Widget을 역할별 파일로 나눴다. DB 연결 고갈은 503, ZIP 생성은 동시 2건으로 제한한다. 상세는 [구현 결과](docs/results/01-implementation.md)의 2026-12-26 절에 있다.
- **화면:** Admin과 체험 보드가 `docs/board.css`를 함께 쓴다. 기준은 [DESIGN.md](DESIGN.md)다.
- **연동 스킬:** [connect-feedback-hub](skills/connect-feedback-hub/SKILL.md). `pnpm skill:install "<경로>"`로 설치하고 `pnpm project:connect <키> "<이름>" "<경로>"`로 등록한다.
- **운영 Hub DB:** `defect-relay` 프로젝트와 연동 인증 행이 추가됐다. 비밀값은 Hub와 `defect-relay`의 `.env`에만 있다.
- **이전 인계의 Vite 오류:** 이후 `pnpm dev`로 API와 Admin이 함께 시작되는 것을 확인했다. 원인은 따로 밝히지 않았다.

스킬은 대상 프로젝트의 `.claude/skills`에 설치된다. Codex에서는 자동으로 뜨지 않을 수 있으니 `SKILL.md`를 직접 읽고 따른다.

## 3. 작업 시작

[AGENTS.md](AGENTS.md)를 먼저 읽는다. Node 26.15.1 이상 26.x, pnpm, PostgreSQL 18(`127.0.0.1:55433`)을 쓴다.

```powershell
pnpm context --start
pnpm preflight
pnpm dev
```

[API](http://127.0.0.1:4000/api/health)와 [Admin](http://127.0.0.1:5174)을 확인한다. `.env`를 바꾸면 API를 다시 시작한다. 전체 검증 전에는 5174를 비운다.

## 4. 다음 작업

### ① `boiler-ops-agent` 실제 화면 확인

- 바뀐 파일은 `frontend/public/feedback-hub/`의 위젯과 `frontend/src/feedback-widget.integrity.json`이다. 새 위젯의 SHA-256은 `7165e13c5746`으로 시작한다.
- 사용자가 스테이징한 v4 연동 위에 위젯 교체가 스테이징되지 않은 상태로 있다. 이전 위젯은 인덱스에 남아 있다. 스테이징 상태를 초기화하지 않는다.
- `docs/index.html`, `docs/local-development.md`, `docs/read/docs-local-development.html`의 변경은 이번 작업이 아니다.
- 확인됨: `scripts/check-feedback.py`(교체 전 실행), 교체 후 타입 검사와 임시 폴더 빌드.
- **완료 기준:** `npm start`로 띄워 로그인, 접수, 캡처, 로그아웃이 되고 위젯 버튼이 기존 버튼을 가리지 않는다. 절차는 [연동 지시서](docs/instructions/02-boiler-ops-integration.md)를 따른다.

### ② `defect-relay` 참고

- 확인됨: 기존 E2E 36개 항목, 실제 Hub에서 `품질 담당 1`의 목록 조회 200. 접수와 캡처는 같은 코드의 사본과 격리 DB로 확인했다.
- 실제 Hub에는 시험 피드백을 남기지 않았다.
- `.gitattributes`를 지우지 않는다. 없으면 Git이 SDK 줄바꿈을 바꿔 SRI가 어긋난다. `.env`는 커밋하지 않는다.
- 비밀번호 없이 사용자를 고르는 앱이다. 이 PC 밖에 공개하기 전에 로그인이 필요하다.

### ③ Codex·Rust 통합 E2E

`tests/project-integration.e2e.test.ts`는 전용 DB 컨테이너와 Rust 실행 파일이 없어 종료 1이다. 화면 선택자는 새 구조에 맞췄지만 실행하지 못했다. 필요한 환경 변수는 테스트 코드 앞부분, 사용법은 [클라이언트 연동](docs/integrations/project-clients.md)에 있다. 평소 쓰는 Hub DB로 돌리지 않는다.

## 5. 주의할 점과 미확인

- **파일 잠금:** 새로 만든 위젯 번들을 Git Bash에서 실행한 프로그램이 읽을 때 `Permission denied`가 간헐적으로 났다. 같은 파일을 PowerShell에서는 읽었다. 원인은 확인하지 못했다.
- **커밋 메시지:** `94390c0`의 메시지에는 줄바꿈 대신 `\n` 글자가 들어갔다. 강제 푸시가 금지라 고치지 않았다. `pnpm git:publish`에는 한 줄 메시지를 쓴다.
- **v4 패치:** [boiler-ops-feedback-integration-v4.patch](docs/results/boiler-ops-feedback-integration-v4.patch)는 이전 위젯을 담고 있다. 이미 적용된 저장소에 다시 적용하지 않는다.
- **미확인:** 스크린리더 실제 낭독, 200% 확대, 한글 조합 중 Enter, BoilerOps 실제 화면.

## 6. 승인이 필요한 일

운영 배포, 푸시, 운영 DB 변경, 데이터 삭제, 두 프로젝트의 추가 커밋은 사용자 승인을 받는다. 강제 푸시와 검사 규칙 완화는 하지 않는다. DockSlate 소스와 기존 컨테이너, 볼륨은 바꾸지 않는다.

수정 후에는 `pnpm verify:changed`, 마지막에는 `pnpm verify:full`을 실행하고 결과를 [구현 결과](docs/results/01-implementation.md)에 남긴다.
