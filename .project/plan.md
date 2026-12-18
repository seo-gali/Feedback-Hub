# Feedback Hub — 전체 프로젝트 기획서

> 상태: **기술 설계 확정안 / Hub 작업 1~10·BoilerOps 로컬 연동·실제 Kafka/AI 회귀·격리 백업 복원 통과 / 운영 준비 미완료**  
> 실제 구현·명령·실패 이력: [구현 결과](../docs/results/01-implementation.md). 아래 기술·기능·완료 기준은 유지한다.
> 기준일: 2026-11-20  
> 분류: **Developer Tools / Developer Experience (DX)**  
> 최초 연동: [BoilerOps Agent](https://github.com/seo-gali/boiler-ops-agent)  
> 로컬 컨테이너: [DockSlate](https://github.com/seo-gali/dockslate)

## 1. 프로젝트 정의

Feedback Hub는 웹 서비스에 삽입하는 **공통 피드백 위젯(SDK)**과 피드백을 중앙에서 처리하는 **관리 플랫폼**이다. 의뢰자는 사용 중인 화면에서 문제를 등록한다. 개발 담당자는 당시의 화면 증거를 확인하고, 담당자를 배정하거나 멘션하며, 수정 결과를 기록한다.

핵심 결과물은 **피드백 1건 = 요청 정보 + 화면 증거 + 채팅형 댓글 + 담당자 + 처리 이력 + 개발 인수인계 ZIP**이다.

- 대상: 웹, 데스크톱, CLI, AI 기반 개발 프로젝트. 웹 위젯은 호스트 프레임워크에 종속되지 않고 네이티브 프로그램은 REST API를 사용한다.
- 첫 웹 위젯 검증 대상: BoilerOps Agent. 개발 활동 첫 검증 대상: Codex.
- 운영 방식: Feedback Hub 독립 저장소·API·DB. 연동 서비스의 DB나 비즈니스 로직을 공유하지 않는다.
- 구현 시작 상태: 이전 스타터의 API·Admin·Widget은 **골격**이었고 주요 기능은 미구현이었다. 현재 구현·실행 결과는 문서 상단의 결과 기록을 따른다.

## 2. 해결하려는 문제 및 완료 조건

**현재 문제**

1. 서비스마다 피드백 기능과 관리 화면을 따로 구현해야 한다.
2. 스크린샷만으로는 오류 발생 당시 DOM 구조와 화면 위치를 재검토하기 어렵다.
3. 의뢰자, 담당자, 다른 개발자의 답변과 책임 소재가 혼동된다.
4. 담당 피드백의 새 댓글이나 `@멘션`을 놓치기 쉽다.
5. 개발자에게 화면·환경·수정 맥락을 매번 수동 전달해야 한다.

**완료 조건**

- BoilerOps Agent의 기존 기능을 유지하며 공통 위젯을 부착하고 피드백을 실제 접수한다.
- 이미지와 정적 DOM 스냅샷을 확인할 수 있고 캡처 실패를 명확히 표시한다.
- 관리자가 프로젝트별로 담당자를 선택하고 댓글을 채팅 형태로 확인한다.
- 멘션·담당 피드백 댓글·담당자 지정·의뢰자 답변·재요청 알림을 DB에 저장한다.
- 한 피드백을 개발용 ZIP으로 내보내고 수정 전후 증빙을 수동 기록한다.
- 다른 프로젝트 사용자·의뢰자의 내부 메모·첨부·알림 접근을 서버에서 차단한다.

## 3. 기술 스택과 선택 근거

| 구분 | 채택 기술 | 담당 영역·선택 이유 |
|---|---|---|
| 개발 언어 | **TypeScript 5.x** | API·Admin·Widget 공통 타입과 계약 관리 |
| 서버 런타임 | **Node.js 26 LTS** | 26.15.1 이상 27 미만, pnpm 사용 |
| API | **Express 5** | 중앙 REST API, 기존 스타터 재사용 |
| DB 드라이버 | **node-postgres (`pg`)** | SQL·트랜잭션을 명시적으로 관리 |
| 관리 웹 | **React 19 + Vite 7** | 피드백 목록·상세·댓글·알림 화면 |
| 공통 SDK | **TypeScript + Web Components + Shadow DOM** | 호스트 프레임워크와 CSS 충돌 최소화 |
| DB | **PostgreSQL 18** | 프로젝트/사용자/피드백/댓글/알림 관계 및 JSONB |
| 파일 | **서버 로컬 비공개 디렉터리** | 최초 로컬 검증에 별도 Object Storage 불필요 |
| DOM 기록 | **rrweb-snapshot** | 정적 DOM 직렬화·재구성, JS 실행 상태는 복원하지 않음 |
| 화면 이미지 | **DOM 기반 캡처 + 직접 파일 첨부 대체** | 브라우저 캡처 제약을 명시하며 사용자 증거 확보 |
| 인증 | **Hub 세션 + 호스트 발급 단기 JWT(HS256)** | 관리자 계정과 서비스 의뢰자 신원 분리 |
| 통신 | **REST / JSON / 파일 업로드** | 댓글과 알림도 REST 기반, 실시간 연결 없음 |
| 프로젝트 | **npm Workspaces 모노레포** | `api`, `admin`, `widget` 단일 저장소 |
| 컨테이너 | **Docker Compose / DockSlate 엔진** | PostgreSQL 실행·상태 관리, 기존 BoilerOps Kafka와 분리 |
| 주요 검증 | **Playwright E2E + API 통합 테스트** | 실제 시나리오·권한·캡처 검증 우선 |

**채택하지 않는 기술:** MongoDB, Redis, Prisma 등 ORM, Next.js, 별도 메시지 큐, Feedback Hub WebSocket, SSE, 메일·푸시 서비스. 현재 요구사항을 구현하는 데 필수적이지 않다.

BoilerOps Agent의 React·FastAPI·Kafka·기존 WebSocket·운전 데이터는 변경하지 않는다. DockSlate는 Docker 엔진을 제공하는 **개발 환경 도구**이며 Feedback Hub의 업무 서버가 아니다.

## 4. 시스템 아키텍처

```mermaid
flowchart TB
    subgraph HOST[BoilerOps Agent - 별도 저장소]
      UI[React 웹 화면]
      AUTH[FastAPI 기존 세션 검증]
      UI -->|기존 API 및 WebSocket| AUTH
      W[Feedback Widget SDK]
      UI --> W
      AUTH -->|서버에서 짧은 수명의 피드백 JWT 발급| W
    end
    subgraph HUB[Feedback Hub - 독립 저장소]
      ADMIN[Admin React]
      API[Express REST API]
      DB[(PostgreSQL 18)]
      FS[(비공개 파일 저장소)]
      ADMIN --> API
      API --> DB
      API --> FS
    end
    W -->|호스트 동일 출처 /feedback-api/v1/* 프록시| API
    DS[DockSlate Docker Engine] -.->|독립 Compose 실행| DB
```

**데이터 흐름**

1. 의뢰자가 BoilerOps 로그인 후 피드백 버튼을 클릭한다.
2. 위젯이 기존 FastAPI의 세션 검증을 거친 **피드백 전용 단기 토큰**을 요청한다.
3. 사용자가 입력하고 명시적으로 캡처를 승인하면 위젯이 내용·이미지·DOM·환경 정보를 전송한다.
4. Hub API는 서명·프로젝트·신원·권한·파일 유형을 검증한 뒤 DB와 비공개 파일 저장소에 기록한다.
5. Admin에서 담당자·상태·댓글을 저장하고, 동일 트랜잭션에서 수신 대상 알림을 생성한다.
6. 사용자는 화면 진입/벨 클릭/새로고침 시 REST로 새 댓글과 알림을 조회한다.
7. 개발자는 ZIP으로 증거를 전달받고 실제 수정 뒤 결과·이미지·커밋을 수동 등록한다.

**네트워크 경계**

- Hub API: `127.0.0.1:4000`, Admin: `127.0.0.1:5174`, PostgreSQL 호스트 포트: `127.0.0.1:55433`.
- BoilerOps 개발 화면: 기존 `127.0.0.1:5173`. Hub 연동 경로는 `/feedback-api/v1/*`이며 기존 `/api/*`를 변경하지 않는다.
- 로컬 포트는 기본 설정값이다. 충돌 시 `.env`에서 변경하며 Docker Context와 기존 볼륨을 임의로 전환·삭제하지 않는다.

## 5. 저장소 구조와 책임

```text
feedback-hub/
├── .project/plan.md              # 전체 기획서 · 설계 기준
├── AGENTS.md                     # Codex 공통 규칙
├── CODEX_TASK.md                 # 최초 구현 작업 진입점
├── README.md                     # 현재 구현 상태·실행 안내
├── .env.example                  # 필수 로컬 설정 샘플
├── docker-compose.yml            # PostgreSQL만 실행
├── apps/
│   ├── api/                     # Express REST · SQL 마이그레이션
│   └── admin/                   # React 중앙 관리 화면
├── packages/
│   ├── widget/                  # 모든 웹 서비스에 설치할 SDK
│   └── contracts/               # Widget/Admin/API의 공통 타입
├── docs/
│   ├── architecture/            # 아키텍처·데이터·인증·캡처 상세
│   ├── contracts/               # API · SDK · 개발 ZIP 계약
│   ├── integrations/            # BoilerOps · DockSlate 작업 경계
│   ├── instructions/            # 구현 순서와 완료 기준
│   ├── references/              # 기존 사내 피드백 참고자료
│   ├── templates/               # 인수인계 README 템플릿
│   └── results/                 # 실제 검증 결과
└── scripts/                     # 로컬 설정·검증
```

BoilerOps 코드는 Hub 저장소 안에 복사하지 않는다. 외부 프로젝트가 위젯을 설치할 때 필요한 변경은 `docs/integrations/boiler-ops-agent.md`에서 따로 관리한다.

## 6. 사용자·역할·인증

| 사용자 구분 | 식별 방법 | 기능 범위 |
|---|---|---|
| 의뢰자 `requester` | 호스트 서비스에서 발급한 단기 JWT | 본인 피드백 등록·조회, 공개 댓글·재요청 |
| 담당자 `member` | Hub 로컬 로그인 + 프로젝트 멤버십 | 프로젝트 피드백 조회, 내부 댓글, 증빙, ZIP |
| 프로젝트 관리자 `admin` | Hub 로컬 로그인 + 프로젝트 멤버십 | 담당자·상태·구성원 관리, 담당자와 동일한 업무 기능 |
| 실제 담당자 `assignee` | 피드백에 연결된 프로젝트 `member`/`admin` | **권한 역할이 아니라 0~1명인 담당 관계** |

- **Hub 관리 화면:** 로컬 관리 계정 + 비밀번호 해시(Argon2id) + HttpOnly 세션 쿠키. 최초 Admin은 개발용 CLI에서 1회 생성하며 공개 회원가입은 없다. 세션은 서버 DB에 저장한다.
- **연동 웹 서비스:** 기존 로그인 세션을 호스트 FastAPI에서 검증한 후 피드백 전용 JWT 발급. `iss`, `aud`, `sub`, `exp`, `iat`, `project_key` 필수. 유효기간 **5분**. Hub는 허용된 issuer·audience·서명 키·프로젝트 매핑을 검사한다.
- **비밀키:** 호스트 FastAPI와 Hub 서버 환경 변수에만 저장. SDK와 브라우저에는 토큰만 전달하며 호스트 개인 접근 키·세션 쿠키·서명 비밀은 전달하지 않는다. JWT 검증은 표준 라이브러리(서버 `jose`, 호스트 `PyJWT`)를 사용한다.
- **외부 신원:** `(provider, external_subject)` 조합으로 Hub 사용자 ID에 매핑한다. 서로 다른 서비스가 같은 `sub`를 사용하더라도 같은 사용자로 취급하지 않는다.
- **권한 원천:** Host JWT에 적힌 `role`이 Hub의 `admin`이나 `member`를 부여하지 않는다. Hub의 `project_members`가 최종 권한 원천이다.
- 프로젝트 식별자는 공개 키이며 인증 수단이 아니다. 모든 객체별 접근 권한을 API에서 재검증한다.

## 7. 데이터베이스 설계

PostgreSQL은 **상태·관계·알림**을 저장하고, 이미지·DOM JSON·HTML·첨부 파일은 비공개 디렉터리에 두어 메타데이터와 해시만 DB에 저장한다.

| 테이블 | 주요 필드·역할 |
|---|---|
| `projects` | 프로젝트 ID, 공개 식별 키, 이름 |
| `project_integrations` | 프로젝트별 호스트 issuer, audience, 서버 측 비밀키 환경 변수 이름 |
| `users` | Hub 사용자 ID, 표시명 |
| `user_identities` | `provider + external_subject` 유일 식별자 → 사용자 |
| `local_credentials` | Hub 로컬 관리자·담당자 로그인 자격 증명 해시 |
| `admin_sessions` | 만료 시각·해시된 세션 토큰 |
| `project_members` | 프로젝트별 사용자 역할 `member/admin` |
| `feedback` | 유형·제목·내용·상태·의뢰자·담당자·버전 |
| `feedback_snapshots` | DOM/정적 HTML/캡처 경로, 문제 위치, 캡처 시각 |
| `feedback_assets` | 업로드 파일 경로, MIME, 크기, SHA-256, 공개 범위 |
| `feedback_comments` | 피드백별 작성자·본문·공개/내부·시각 |
| `feedback_mentions` | 댓글별 `mentioned_user_id` |
| `feedback_events` | 접수·배정·상태·재요청·증빙 이력 |
| `notifications` | 수신자·원인 이벤트·유형·읽은 시각 |
| `feedback_evidence` | 수정 전후 파일·커밋·원인·검증 기록 |

**관계·무결성 규칙**

- 모든 피드백은 단 하나의 프로젝트에 속한다. 의뢰자는 Hub 사용자 ID로 연결된다.
- 담당자는 해당 프로젝트 구성원 0~1명으로 제한한다. 담당자 변경은 이벤트로 남긴다.
- 댓글은 순서가 보장되는 기록이며 `author_id`를 유지한다. 멘션은 문자열이 아닌 사용자 ID로 연결한다.
- 내부 댓글·첨부는 의뢰자 API, 알림 본문, 인수인계 ZIP에서 제외한다.
- 댓글 작성과 수신자별 알림 생성은 **단일 DB 트랜잭션**으로 처리한다.
- 동시 담당자·상태 변경은 `feedback.version`을 이용해 변경 충돌을 감지한다.
- 초기 SQL은 `001_init.sql`, `002_feedback_workflow.sql`을 유지하고, 인증·신원·HTML 필드 확장은 `003_architecture.sql`로 추가한다.
- 운영 안정성 보완의 댓글 재시도 UUID와 유일 인덱스는 `004_comment_submission.sql`로 추가했다. 기존 적용 SQL·댓글은 유지하며 정책과 실제 검증은 [API 계약](../docs/contracts/api.md)과 [결과](../docs/results/18-operational-stability.md)를 따른다.

## 8. 피드백·댓글·알림 동작

**피드백 종류:** 버그, 개선 제안, AI 품질, 기타.

**상태:** `received`(접수) → `review`(검토 중) → `progress`(진행 중) → `done`(반영됨). `hold`(보류)는 별도 처리 상태이며, 의뢰자는 `done` 또는 `hold`에서 `re_requested`(재요청)를 선택할 수 있다. 관리자는 재요청을 검토 상태로 전환한다. 상태·담당자 변경은 중앙 시스템 메시지로 보인다.

**채팅처럼 보이는 댓글:** 웹소켓 채팅이 아니다. 의뢰자 왼쪽, 담당자/내부 참여자 오른쪽, 시스템 기록 가운데. 역할 표시는 메시지 작성 당시의 ID를 기준으로 유지한다. 내부 메모는 별도 영역에서 보이며 의뢰자에게 숨긴다.

| 발생 이벤트 | 알림 수신 대상 |
|---|---|
| 담당자 지정·변경 | 새 담당자 |
| 타인이 담당 피드백에 댓글 작성 | 현재 담당자 |
| `@멘션` | 권한 있는 프로젝트 구성원 |
| 의뢰자 피드백에 공개 답변 작성 | 해당 의뢰자 |
| 의뢰자가 재요청 | 담당자, 미배정이면 프로젝트 관리자 |

**중복 규칙:** 본인이 만든 이벤트는 본인에게 알리지 않는다. 동일 댓글의 동일 수신자에게는 알림 1개만 저장하며 `mention > reply > comment` 우선순위를 적용한다. 내부 메모의 본문을 권한 없는 사용자 알림에 실어 보내지 않는다.

**갱신 방식:** 페이지 진입, 목록 재조회, 알림 버튼 클릭, 새로고침 때 REST API 호출. WebSocket·SSE·자동 폴링은 기본 범위에서 제외한다.

## 9. 화면 캡처·DOM/HTML 보존

**저장하는 자료**

1. 시각 증거: PNG 또는 WebP. 영역 선택/화면 캡처, 실패 시 직접 이미지 첨부.
2. 구조 증거: `rrweb-snapshot`의 **정적 DOM JSON**.
3. 열람용 사본: 안전하게 재구성한 **스크립트 비활성 정적 HTML**(생성 가능한 경우에만).
4. 메타데이터: URL의 `pathname`, `screen_id`, 앱 버전, 브라우저, viewport·scroll, 캡처 시각, 선택 요소 좌표·DOM 힌트.

**보존의 한계:** DOM 스냅샷은 실행 중인 React 상태·서버 응답·원본 JS를 복구하는 백업이 아니다. BoilerOps의 WebGL/Three.js 화면은 DOM 캡처에서 빠지거나 왜곡될 수 있다. HTML 복원이 실패하면 **미복원**으로 표시하고 원본 이미지/직접 첨부를 사용한다. 성공한 것처럼 빈 HTML을 생성하지 않는다.

**수집 기준:** 사용자가 피드백을 제출하며 캡처를 명시적으로 선택할 때만 수집한다. 자동 세션 녹화·키 입력 추적 없음. `data-feedback-private` 및 비밀번호·토큰·개인정보·민감 데이터는 이미지와 DOM 양쪽에서 마스킹·차단한다. 검증되지 않은 캡처는 업로드하지 않는다. 관리자 HTML 열람은 강력하게 제한된 sandbox iframe에서 외부 네트워크·스크립트·상위 문서 접근을 차단한다.

## 10. 화면 구성

**Widget(의뢰자):** 하단 피드백 버튼 → 유형·제목·내용 → 캡처/영역 선택/직접 첨부 → 전송 전 미리보기 → 접수 완료 → 내 피드백 목록/상세/공개 대화/재요청. 입력 중 닫았다 열면 작성 내용 유지(민감 입력과 캡처 이미지는 기본 자동 영구 저장하지 않음).

**Admin(내부 담당자):** 로그인 → 전체/프로젝트별 목록, 상태·유형·담당자 필터, 검색, 페이지네이션 → 피드백 상세(화면 이미지/HTML/환경/파일) → 채팅형 대화(공개/내부 메모 분리) → 담당자 선택·상태 변경 → 알림 센터(내 담당·멘션·읽지 않음) → 인수인계 ZIP → 개발 결과/전후 이미지 등록.

**반응형:** 위젯은 호스트 레이아웃을 밀거나 수평 스크롤을 만들지 않는다. Admin은 데스크톱과 모바일에서 목록·상세를 단일 컬럼으로 재배치한다. 표의 긴 내용을 가로 스크롤만으로 대체하지 않는다.

## 11. API와 SDK 계약

공통 API 기본 경로는 **`/api/v1`**, 호스트 개발 프록시는 **`/feedback-api/v1` → Hub `/api/v1`**로 대응한다.

| 메서드 | 경로 | 용도 |
|---|---|---|
| POST | `/auth/login`, `/auth/logout` | Hub 내부 사용자 세션 |
| GET | `/auth/me` | Hub 현재 로그인·프로젝트 역할 |
| GET | `/projects`, `/projects/:key/members` | 프로젝트/담당자 조회 |
| POST/GET | `/feedback`, `/feedback/:id` | 피드백 작성·목록·상세 |
| PATCH | `/feedback/:id` | 담당자·상태 변경(권한 제한) |
| POST/GET | `/feedback/:id/comments` | 댓글/내부 메모, 멘션 ID 지정 |
| POST | `/feedback/:id/re-request` | 의뢰자 재요청 |
| POST/GET | `/feedback/:id/assets` | 권한 검증 첨부 처리 |
| GET | `/feedback/:id/snapshots/:snapshotId` | 이미지·DOM·정적 HTML 조회 |
| GET | `/notifications`, `/notifications/unread-count` | 알림 목록·읽지 않은 수 |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | 읽음 처리 |
| POST/GET | `/feedback/:id/evidence` | 개발 결과 수동 증빙 |
| GET | `/feedback/:id/handoff.zip` | 개발 인수인계 ZIP |

세부 Request/Response, 에러 규칙 및 인증 유형은 `docs/contracts/api.md`를 기준으로 한다. 목록은 기본 20건 페이지네이션, 최신순 정렬을 채택한다.

**SDK 설치 계약**

```ts
initFeedbackWidget({
  apiBaseUrl: '/feedback-api/v1',
  projectKey: 'boiler-ops-agent',
  getToken: async () => { /* 기존 호스트 인증을 거쳐 단기 토큰 반환 */ },
  screenId: 'dashboard',
  appVersion: 'host-app-version',
});
```

SDK 초기화는 사용자 로그인 후 한 번 수행한다. 중복 마운트·로그아웃 시 정리·화면 변경 때 `screenId` 갱신을 지원한다. 공개 인터페이스는 `docs/contracts/widget-sdk.md`에 명시한다.

## 12. 개발 인수인계 ZIP

권한을 가진 프로젝트 구성원이 피드백 1건을 내보낸다.

```text
feedback-<id>.zip
└── feedback-<id>/
    ├── README.md           # 원인 분석을 위한 맥락·검증 기준
    ├── feedback.json       # 표준화된 피드백/화면/환경/공개 댓글
    ├── images/             # 화면 이미지·문제 위치 이미지
    ├── snapshots/          # DOM JSON·정적 HTML(안전한 경우)
    └── files/              # 공개 첨부
```

ZIP은 개발 **참고 자료**이며 실제 코드를 자동 수정하지 않는다. 내부 메모·내부 첨부·시크릿·쿠키는 포함하지 않는다. 수정을 완료한 개발자는 실제 결과, 전후 이미지, 커밋 SHA, 테스트 결과를 Admin에 수동 기록한다. 규격은 `docs/contracts/handoff-zip.md`를 따른다.

## 13. 첫 번째 연동 — BoilerOps Agent

- 저장소: https://github.com/seo-gali/boiler-ops-agent
- 기존 React 웹·FastAPI 세션·WebSocket·Kafka·AI 기능은 유지한다.
- 로그인한 화면에 위젯을 단 한 번 마운트한다. 위젯은 호스트 프레임워크를 직접 참조하지 않는다.
- 호스트 FastAPI에서 기존 사용자 세션 확인 후 단기 JWT를 발급하는 최소 연결 엔드포인트를 만든다. 서명용 비밀키는 호스트 서버와 Hub 서버의 환경 변수에만 둔다.
- 기존 `/api` 경로/CSP를 통째로 변경하지 않는다. 위젯 번들은 호스트와 같은 출처로 로드하고 `/feedback-api` 프록시만 별도로 추가한다.
- WebGL/그래프 화면에서 이미지와 DOM 재현 결과를 실제 화면과 대조한다. 재현이 불완전하면 명시한다.
- 연동 성공은 **BoilerOps 로그인→접수→Admin 처리→댓글/멘션→알림→재요청→ZIP→수정 증빙**의 E2E로 확인한다.

## 14. 로컬 개발·Docker 구조

- **Windows 11 + Node.js 26.15.1 + pnpm + DockSlate** 기반.
- Hub의 PostgreSQL만 `docker-compose.yml`로 실행한다. API와 Admin은 Windows에서 `npm run dev`로 실행한다.
- DockSlate가 연결한 Docker Context를 읽기 전용으로 확인한다. 다른 프로젝트의 Kafka/볼륨·WSL 배포판을 건드리지 않는다.
- `.env`는 로컬에서 생성하고 Git에 올리지 않는다. 기본 DB `feedback_hub`, 포트 `55433`은 설정으로 변경 가능하다.
- 보안 설정이 갖춰지지 않은 로컬 API/스토리지는 외부 네트워크에 공개하지 않는다.

## 15. 검증 및 완료 판정

| 구분 | 최소 완료 기준 |
|---|---|
| 구조 | npm Workspaces, 파일·문서 경로, DB 마이그레이션 정상 |
| 인증 | 로그인/만료/잘못된 issuer·signature·audience 거부, 프로젝트 권한 분리 |
| 접수 | BoilerOps에서 실제 전송, 중복 제출·파일 누락 처리 |
| 화면 | 캡처·DOM/HTML 저장 및 실패 표시, 개인정보 비노출 |
| 협업 | 담당자 배정·채팅형 댓글·내부 메모·멘션 사용자 선택 |
| 알림 | 본인 알림 제외·중복 제거·읽음·타 사용자 차단 |
| 워크플로 | 상태 변경·재요청·이력 보존·동시 변경 충돌 처리 |
| 인수인계 | ZIP 구조·JSON·파일 해시·공개 범위 검증 |
| 회귀 | BoilerOps 기존 API·WebSocket·화면 기능에 영향 없음 |
| 테스트 | API 통합/E2E 통과, 실제 로그와 결과 문서 기록 |

**검증하지 않은 기능은 구현 완료라고 표시하지 않는다.** Codex 실행 전 이 기획서·계약 문서를 먼저 읽고, 구현 중 변경이 필요한 기술 선택은 이유·영향을 보고한다.

## 16. 비범위

실시간 채팅, Feedback Hub WebSocket/SSE, 메일·SMS·브라우저 푸시, 자동 세션 리플레이, AI 자동 분류·수정, Git 커밋 자동 수행, GitHub Issue 자동 생성, 운영 배포·S3 전환, 네이티브 앱 SDK, 사내 업무 데이터 이식. 이 항목들은 현재 구현하지 않는다.

## 17. 프로젝트 통합 관리 확장

- Admin에서 소속 프로젝트를 검색하고 피드백의 상태별 건수와 최근 개발 활동을 확인한다. 기존 프로젝트 중 하나 이상에서 관리자 역할이 있는 Hub 계정이 프로젝트를 등록할 수 있으며, 등록자는 새 프로젝트의 관리자가 된다. 프로젝트별 관리자가 해당 프로젝트의 프로필을 수정한다.
- 프로필은 이름, 설명, 유형(Web·Desktop·CLI·AI), 기술 스택, 인증정보 없는 Git 주소, 개발 PC와 디렉터리 쌍, 사용 중인 AI 도구를 보관한다. 기존 프로젝트는 `Web`으로 분류하고 나머지 정보는 입력 전까지 비운다. 프로젝트 키와 기존 피드백 관계를 유지한다.
- 소속 Hub 계정이 선택한 프로젝트에 세션 메타데이터를 REST로 기록한다. 개발 도구·세션 ID·작업 디렉터리·활동 시각은 출처가 확인된 값을 사용하고 모델은 확인된 경우에만 기록한다. Codex의 사용자가 명시적으로 고른 로컬 세션 메타데이터만 전송한다. 프롬프트·응답 전문·소스·자격 증명은 수집 대상에서 제외한다.
- 네이티브 피드백은 기존 접수·업무·파일 권한을 사용한다. 버전·실행 환경·오류 설명 및 검토된 이미지·텍스트 첨부를 지원하고 HTML·DOM 없이 처리한다. 웹 Widget과 네이티브 피드백은 같은 보드에 표시한다.
- 멀티테넌트, 조직, 결제, 별도 Rust Bridge, 데몬, 전체 디스크 탐색, 원격 에이전트 실행, 배포·푸시, 기존 외부 프로젝트 원본 변경, 백업 정책 변경은 제외한다.
- 적용 순서와 검증 기준은 [통합 관리 구현 지시서](../docs/instructions/03-project-integration.md)를 따른다.

## 18. 근거 문서

- [BoilerOps Agent 공식 저장소](https://github.com/seo-gali/boiler-ops-agent)
- [DockSlate 공식 저장소](https://github.com/seo-gali/dockslate)
- [rrweb-snapshot 공식 문서](https://rrweb.com/docs/packages/rrweb-snapshot/)
- [MDN Screen Capture API](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia)
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

**문서 상태 안내:** 이 문서는 구현할 시스템에 대한 기술 설계이며, 의존 패키지 설치·브라우저 E2E·BoilerOps 로컬 연동을 실행해 검증한 결과 문서는 아니다.
