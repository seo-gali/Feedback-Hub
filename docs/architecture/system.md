# 시스템 아키텍처

> [기획서](../../.project/plan.md)와 [API 계약](../contracts/api.md)을 따른다. API 모듈 분리 결과와 검증 한계는 [검증 기록](../results/27-api-architecture.md)에 정리했다.

## 서비스 구조

Express 프로세스 하나에서 업무별 모듈을 분리한다. 프로젝트와 피드백은 같은 PostgreSQL과 기존 인증을 사용한다. 댓글·멘션·알림을 한 트랜잭션으로 처리하고 웹과 네이티브 접수가 같은 보드에 도달하도록 한다.

```mermaid
flowchart LR
  admin[관리 화면] -->|쿠키 세션| api[공통 요청 처리]
  codex[선택한 Codex 세션] -->|연결 스크립트와 쿠키 세션| api
  widget[웹 위젯] -->|호스트 프록시와 JWT| api
  native[Rust 등 네이티브 앱] -->|프로젝트 JWT| api
  api --> projects[프로젝트와 개발 활동]
  api --> feedback[접수와 업무 처리]
  api --> evidence[첨부와 화면 자료]
  api --> exportZip[인수인계 ZIP]
  api --> inbox[알림 조회와 읽음]
  projects --> db[(PostgreSQL)]
  feedback --> db
  feedback -->|같은 트랜잭션| notify[알림 기록]
  notify --> db
  inbox --> db
  evidence --> db
  exportZip --> db
  evidence --> files[비공개 파일 접근]
  exportZip -->|검증된 읽기| files
```

화살표는 호출 경로다. 인증 후에도 각 작업은 프로젝트 소속과 자료 공개 범위를 검사한다. 프로젝트 관리와 개발 활동에는 Hub 세션이 필요하다. 세부 권한은 [권한표](data-and-auth.md)를 따른다.

## API 모듈 경계

| 기능 | 담당 파일 | 호출 규칙 |
|---|---|---|
| 프로젝트 | `projects.ts` | 기본 목록·검색·구성원 경로를 처리한다. 로그인과 내 정보 조회는 기본 목록과 같은 `listMemberProjects`를 호출한다. |
| 피드백 접근 | `feedback-access.ts` | 목록·상세에 같은 공개 범위를 적용한다. 댓글·업무·첨부·ZIP에서 호출자의 DB 연결과 행 잠금 옵션을 유지한다. |
| 비공개 자료 | `asset-storage.ts` | 업로드, 다운로드, ZIP, 백업의 경로·크기·SHA-256 검증을 공유한다. 라우터가 권한을 확인하고 트랜잭션을 관리한다. |
| 알림 | `notification-writes.ts`, `notifications.ts` | 댓글·담당 배정·재요청에서 같은 트랜잭션으로 알림을 기록한다. 조회와 읽음 처리는 수신자 범위를 적용한다. |

### 요청과 데이터 경계

- `app.ts`는 설정과 라우터를 조립한다. IP 제한, 출처 검사, 본문 처리, 로그인 전용 제한을 유지한다. 보호 경로에서는 인증 → 사용자별 제한 → 세션 변경 요청의 출처·CSRF 검사 → 업무 권한 검사 순서를 지킨다. 파일·스냅샷 본문은 기존 전용 파서가 처리한다.
- 관리 화면은 `App.tsx`에서 세션과 선택 프로젝트를 관리한다. 프로젝트 유형에 관계없이 `ProjectDashboard`에서 같은 `FeedbackBoard`로 이동한다. 프로젝트를 바꾸면 이전 요청의 늦은 응답이 새 화면에 표시되지 않아야 한다.
- 개발 활동은 명시적으로 선택한 세션의 허용된 메타데이터만 받는다. 프로젝트·보고자·도구·세션 ID가 같으면 최신 활동 시각을 유지한다. 미확인 모델은 빈 값으로 둔다. 프롬프트·응답·소스·자격 증명은 수집하지 않는다.
- 웹과 네이티브 입력은 접수 시점에 각 형식으로 검증한다. 이후 상태·담당자·댓글·알림·내보내기 규칙은 공유한다. 네이티브 접수에는 DOM과 HTML이 필요 없다.
- 저장량을 늘리는 작업은 같은 DB 트랜잭션에서 프로젝트별 잠금과 용량 검사를 수행한다. 파일 시스템은 DB 롤백에 참여하지 않는다. 실패 시 해당 시도에서 새로 만든 파일만 정리하며 커밋 결과가 불명확하면 참조 여부부터 확인한다. [자료 저장 규칙](capture-and-storage.md)

변경 시에는 [프로젝트 통합 E2E](../../tests/project-integration.e2e.test.ts)와 기존 API·브라우저 회귀, [BoilerOps 실제 연동](../instructions/02-boiler-ops-integration.md)을 각각 검증한다.

## 저장소 경계

| 저장소 | 구성 | 변경 허용 범위 |
|---|---|---|
| feedback-hub | API, Admin, Widget, PostgreSQL, 저장 파일 | 독립적으로 구현 |
| boiler-ops-agent | React, FastAPI, 세션, Kafka, WebSocket | SDK 설치·전용 토큰 엔드포인트·프록시만 최소 변경 |
| dockslate | 데스크톱 Docker 엔진 및 CLI | 소스 수정 없음, 기존 컨테이너/볼륨 보호 |

## 기존 웹 위젯 흐름

1. 호스트 사용자 로그인 → 기존 호스트 세션 확인.
2. 사용자가 Widget 실행 → `GET /api/feedback-token`(호스트에서 실제 경로 결정) 요청.
3. 호스트가 서버 비밀키로 5분 JWT 서명 → 브라우저에 반환.
4. Widget에서 `/feedback-api/v1`로 제출 → 호스트 프록시가 Hub `/api/v1`로 전달.
5. Hub가 서명, `iss/aud/sub/exp/project_key` 및 프로젝트 구성을 검증.
6. Hub가 원격 신원을 `(provider,sub)`로 매핑하고 피드백과 파일 저장.
7. Admin은 Hub 로컬 로그인 세션으로 업무 처리.
8. 알림은 DB에 저장하며 읽기 시점에 REST 조회.

## 실행 단위

- `apps/api`: 요청 인증, 권한 검사, 업무별 SQL 처리와 비공개 파일 접근을 담당한다.
- `apps/admin`: API 호출만 수행. 직접 PostgreSQL 및 파일 디렉터리 접근 금지.
- `packages/widget`: 프레임워크 비종속 화면과 DOM 수집. DB 직접 접근 금지.
- PostgreSQL: 로컬에서 DockSlate 엔진의 독립 Compose 프로젝트로 실행.
- File store: API 프로세스가 접근 가능한 `.local/storage`, 웹 정적 루트 밖.

## 서비스 설계 원칙

- 프로젝트 식별자는 인증 수단이 아니다. 피드백 ID만 알아서는 접근 불가능하다.
- 관리자용 쿠키 세션과 위젯용 JWT 인증 코드를 구분한다.
- API 실패 시 호스트 서비스의 기본 화면·로그인·Kafka 흐름을 방해하지 않는다.
- 동일 위젯을 일반 HTML에서 초기화할 수 있어야 한다. BoilerOps 고유 구현은 `packages/widget`으로 유입시키지 않는다.
- WebSocket은 BoilerOps 기존 모니터링 기능에만 남기며 Hub 협업은 요청/응답 REST 사용.
- API 호출 결과에 내부 메모·다른 사용자의 인증 정보·첨부 실제 경로를 포함하지 않는다.

## 설계상 제약

- 로컬 개발용 API와 파일 저장소는 127.0.0.1에 바인딩한다. 외부 배포에 대한 지침은 이 작업 범위가 아니다.
- WebGL 캔버스는 정적 DOM 복원으로 완전 재현할 수 없다. 이미지 캡처 누락을 감지하고 직접 첨부를 제공한다.
- 현재 `asset-storage.ts`는 새 파일을 배타적으로 생성해 쓰고 동기화한다. 프로세스가 중단되면 DB에서 참조하지 않는 파일이 남을 수 있다.

## 구현 확인 포인트

- Hub API와 Admin을 종료해도 BoilerOps 기존 기능이 계속 동작한다.
- 호스트 `/api/session` 요청과 `/feedback-api/v1/*` 요청이 서로 다른 서버에 연결된다.
- DockSlate의 `docker context show`, `docker info`, `docker compose version` 확인 후에만 관련 Compose 조작 수행.
- 수정 대상의 Git 저장소/브랜치 상태를 확인하고 별도 저장소에 우발적 변경을 남기지 않는다.
