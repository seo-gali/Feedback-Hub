# 작업 7 알림 검증

> 작업 7 완료. 실제 DB/API·Admin/Widget 브라우저·권한/파일 회귀 38개 및 전체 빌드·타입·실제 비밀값 대조 통과. Docker CLI 접근 거부는 별도 미해결 환경 제한으로 유지한다.

댓글/멘션·담당자 변경과 같은 트랜잭션에서 알림을 기록한다. 멘션 > 공개 답변 > 담당 댓글 우선순위로 수신자별 하나만 저장하고 자기 알림을 제외한다. 알림 조회·읽음 처리에는 수신자·프로젝트·공개 범위를 적용하며 연결된 관리자 신원의 JWT도 내부 알림을 읽지 못한다. 재요청 수신 규칙 함수는 담당자 또는 미배정 프로젝트 관리자를 대상으로 구현했으며 실제 재요청 엔드포인트 연동은 작업 8 범위다.

- 변경: `apps/api/src/notifications.ts`, `comments.ts`, `feedback.ts`, `app.ts`; DTO와 댓글 위치 조회; `apps/admin/src/NotificationBell.tsx`, `App.tsx`, `FeedbackBoard.tsx`, `Discussion.tsx`, `styles.css`; `packages/widget/src/index.ts`; 테스트/명령.
- 읽기는 화면 진입·벨/목록 열기·수동 새로고침·읽음 처리 때만 REST로 수행한다. WebSocket/SSE/자동 폴링을 추가하지 않았다.
- 테스트 helper에 알림 저장 실패 주입만 추가해 실제 PostgreSQL 트랜잭션 롤백을 확인한다. DB 구조·SQL·인증·의존성·버전·lock 변경 및 기존 파일/데이터 삭제 없음.
- 실행 직전 기존 외부 파일 6395개와 Chrome 273개 매니페스트·해시를 검증했다. 비밀값은 로그/문서에 출력하지 않는다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| contracts/API 빌드 | 각각 0 | 알림 서버 타입 검사 |
| `npm run test:notifications` 최초 | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run build` Admin/Widget 연동 후 | 0 | 전체 빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/notifications.test.ts tests/widget.test.ts tests/auth-remaining.test.ts tests/feedback.test.ts` 최초 | 2 | 테스트 create 함수의 기본 헤더 타입이 Bearer로 좁게 추론돼 세션 헤더 전달이 거부됨. Record<string,string>을 명시해 수정. 후속 검사는 실행 전 중단 |

API에서 담당자 지정·멘션 우선순위·동일 댓글 수신자 중복 방지·자기 알림 제외·내부 본문 비노출·타 사용자 접근 차단·필터·읽음/전체 읽음과 수신 규칙을 확인했다. 알림 INSERT에 의도한 장애를 주입한 두 요청은 HTTP 500이었다. 실제 댓글/멘션·담당 변경/version·시스템 이벤트가 함께 롤백됐고 재시도가 성공했다. 이 두 `API request failed: Error` 출력은 의도한 결함 주입이며 최종 명령 실패가 아니다.

실행 로그와 명령별 종료 코드는 `.local/task7-checks.log`에 덧붙여 보존한다. 이전 실행 세션의 종료 출력을 회수할 수 없던 빌드는 완료 근거로 쓰지 않고 위 전체 빌드를 다시 확인했다.

## DB 중지에 따른 재검증 중단과 복구

타입 선언 수정 뒤 테스트 타입 검사는 종료 코드 0이었다. 이어 `npm run test:notifications`는 종료 코드 1, PostgreSQL 127.0.0.1:55432 ECONNREFUSED로 시작 전에 실패했다(1 test, 0 pass, 1 fail). 이후 브라우저·회귀 명령은 실행하지 않았다.

Docker 진입점 SHA-256 대조 후 읽기 전용 `docker context show`, `docker info --format '{{.ServerVersion}}'`, `docker compose version`은 각각 종료 코드 125, OS 접근 거부 5였다. 실행 계정은 codexsandboxoffline이며 두 docker.exe의 Windows 파일 ACL은 Users ReadAndExecute를 허용한다. 진입점 파일 읽기/해시와 프로세스 실행은 가능했으므로 실행 파일 자체의 일반 읽기·실행 권한 부족으로 단정하지 않는다. DockSlate 내부의 어느 연결/작업에서 OS 오류 5가 발생하는지는 미확정이다. 권한 상승·보안 완화·컨텍스트 전환·컨테이너/볼륨 변경은 하지 않았다.

사용자가 기존 feedback-hub-postgres-1이 중지 상태였고 해당 컨테이너를 시작했다고 답했다. 실제 TCP/SQL 검사와 중단된 검증을 재개한다. Docker 접근 거부 자체가 해결됐다고 처리하지 않는다.

## 최종 검증

사용자 시작 뒤 TCP 연결 성공과 `/api/health` HTTP 200을 확인했다. 같은 두 해시 검증 후 중단된 검증을 재개했으며 전체 종료 코드는 0이다. 기존 설치·관리자 생성·마이그레이션을 반복하지 않았다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build` | 0 | contracts·Widget·API·Admin 전체 빌드 |
| 위 테스트 `tsc --noEmit ...` 수정 후 | 0 | 테스트/서버 타입 검사 |
| `npm run test:notifications` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run test:comments` | 0 | 6 tests, 6 pass |
| `npm run test:widget` | 0 | 7 tests, 7 pass. Admin/Widget 알림 필터·읽음·오래된 댓글 이동 포함 |
| `npm run test:auth:remaining` | 0 | 6 tests, 6 pass. 실제 브라우저 역할/격리/로그아웃 포함 |
| `npm run test:feedback` | 0 | 6 tests, 6 pass |
| `npm run test:files` | 0 | 7 tests, 7 pass |
| `npm run check:client-secrets` | 0 | 최신 산출물 5개에서 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |

총 38개 통과. 브라우저에서 51개 후속 댓글을 준비해 기본 최신 페이지에 없는 알림 대상 댓글의 실제 페이지 계산·강조/이동을 확인했다. 읽음·전체 읽음 뒤 실제 수신자별 미확인 수 변화, 다른 사용자 알림 유지와 320px 팝업도 검증했다. 댓글·알림 INSERT 장애의 원자적 롤백과 JWT 내부 알림 차단은 API에서 확인했다.

작업 7의 수신 규칙·중복/자기 알림 제외·원자성·수신자 격리를 확인했으므로 완료 처리한다. 재요청의 수신 규칙 함수는 실제 DB로 검사했으며 HTTP 재요청 트리거는 작업 8에서 연결·검증한다. pg의 단일 테스트 연결 동시 query 경고는 남아 있고 다중 연결 부하 시험은 하지 않았다. 기존 소스·사용자 데이터 삭제 없음.
