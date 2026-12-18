# 작업 8 상태·재요청 검증

> 작업 8 완료. 실제 상태/재요청 API·브라우저·CRUD/알림 회귀 26개 및 전체 빌드·비밀값 대조 통과. 이전 실패와 원인은 아래에 보존한다.

관리자는 접수→검토→진행→반영 순서와 접수/검토/진행→보류, 보류/재요청→검토 전이만 수행한다. 완료/보류의 작성자 본인 재요청은 전용 엔드포인트에서 version을 검사하며 이전 본문·댓글·파일/수정 증빙·담당자를 유지한다. 선택한 재요청 내용은 공개 댓글이며 상태/이력/알림과 함께 커밋한다.

변경: 공통 전이표, `apps/api/src/workflow.ts`와 기존 상태/알림 연결, Admin 허용 상태/본인 재요청 UI, Widget 재요청/충돌 안내, 테스트 및 계약. SQL·DB 구조·인증 방식·의존성·lock 변경 없음. 기존 소스·사용자 데이터 삭제 없음.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| contracts/API 빌드 | 각각 0 | 상태·재요청 서버 타입 검사 |
| `npm run test:workflow` 최초 | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run build` UI 연결 후 | 0 | 전체 빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/workflow.test.ts tests/widget.test.ts tests/feedback.test.ts` | 0 | 테스트/서버 타입 검사 |
| `npm run test:workflow` 재검증 | 0 | 6 tests, 6 pass |
| `npm run test:widget` 최초 전이 연동 | 1 | 8 tests 중 6 pass, 2 fail(상위 포함). 새 상태 순서 흐름에서 PATCH 응답 대기 TimeoutError. 이후 명령 미실행 |

상태 변경 성공 후 목록과 상세를 함께 재조회하면서 뒤늦은 상세 응답이 다음 상태 편집 값을 덮어쓸 수 있었다. 목록 갱신과 명시적 상세 갱신을 분리했다. 상태 변경 응답을 상세에 적용한 뒤에는 목록/시스템 대화만 갱신하며, 사용자 새로고침·알림 이동은 상세도 다시 읽는다. 임의 대기나 오류 숨김을 추가하지 않았다.

API는 잘못된 순서/권한·중복/오래된 version 거부, 실제 version 증가, 이전 댓글/자산 참조/수정 기록 행 보존, 담당자/미배정 관리자 알림, 알림 저장 장애 시 상태·새 댓글·이력 롤백, Hub 로컬 계정 본인 재요청과 자기 알림 제외를 확인했다. 자산/수정 기록 보존은 테스트 DB의 기존 행을 준비해 검사했으며 실제 외부 서비스 증빙 검증으로 주장하지 않는다.

외부 파일 6395개·Chrome 273개 해시는 실행 직전 기존 기대값으로 검증했다. 원자성 검사에서 의도한 알림 INSERT 장애의 HTTP 500은 예상 결과이며 정상 성공으로 바꾸지 않았다. 다중 DB 연결 경쟁/부하와 전체 업무 E2E·BoilerOps 회귀는 후속 범위다.

## 최종 검증

위 해시 검증 후 순서대로 실행했으며 전체 종료 코드는 0이다. 실행 로그/명령별 종료 코드는 `.local/task8-checks.log`에 보존했다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build` 수정 후 | 0 | contracts·Widget·API·Admin 전체 빌드 |
| `npm run test:workflow` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run test:widget` | 0 | 8 tests, 8 pass, 0 fail, 0 skipped |
| `npm run test:feedback` | 0 | 6 tests, 6 pass. 상태 순서에 맞춘 기존 CRUD 회귀 |
| `npm run test:notifications` | 0 | 6 tests, 6 pass. 실제 재요청 연결 뒤 수신 규칙 유지 |
| `npm run check:client-secrets` | 0 | 최신 산출물 5개에서 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |

브라우저에서 검토→진행→반영을 연속 변경하고 의뢰자가 재요청한 뒤 이전 공개 대화/재요청 사유·담당자 알림과 관리자의 재검토 전이를 확인했다. 이 과정의 미전송 댓글 초안도 유지됐다. 완료 기준을 확인했으므로 작업 8을 완료 처리한다. 다음은 작업 9 ZIP·수동 수정 증빙이다. 기존 소스·사용자 데이터 삭제 없음.
