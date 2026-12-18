# 작업 6 댓글·멘션 검증

> 작업 6 완료. 댓글 API·Admin/Widget 브라우저·기존 CRUD 회귀·빌드·타입·실제 비밀값 대조가 통과했다. 알림과 전체 업무 E2E는 후속 작업이다.

- `apps/api/src/comments.ts`: 실제 인증 작성자, 공개/내부 댓글, 프로젝트 구성원 ID 기반 멘션, 요청자 공개 참여자 범위, 원자적 댓글/멘션 저장, 대화 페이징 및 시스템 이력 조회.
- `apps/admin/src/Discussion.tsx`, `FeedbackBoard.tsx`, `styles.css`: 공개/내부 분리, ID가 연결되는 구성원 자동완성, 의뢰자/참여자/시스템 배치, 수동 갱신과 초안 유지.
- `packages/widget/src/index.ts`: 본인 공개 대화·공개 참여자 멘션·공개 답변. 전체 구성원/내부 메모 UI나 관리 권한을 제공하지 않음.
- `packages/contracts/src/index.ts`, `apps/api/src/http.ts`: 대화 DTO·상태/이력 표시 및 기존 페이징 검사 재사용.
- `tests/comments.test.ts`, `widget.test.ts`, `feedback.test.ts`, `package.json`: 실제 DB/API·브라우저 및 새 입력 폼을 구별하는 선택자 갱신.

신규 의존성·버전·lock·SQL·DB 구조·인증 변경 및 기존 파일/데이터 삭제 없음. 기존 기록과 같은 외부 파일 6395개·Chrome 273개의 해시를 실행 직전 검증했다. 자격 증명은 무작위 테스트 전용이며 비밀번호·JWT 키·토큰 값을 출력하지 않았다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| contracts/API 빌드 | 각각 0 | 댓글 서버 타입 검사 |
| `npm run test:comments` 최초 및 브라우저 검사 전 재검증 | 각각 0 | 각 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run build` Admin 대화 추가 후 | 0 | 전체 빌드 |
| `npm run build` Widget 공개 대화 추가 후 | 0 | 전체 빌드 |
| `npm run test:widget` 첫 댓글 연동 검사 | 1 | 6 tests 중 2 pass, 4 fail(상위 포함). 새 캡처/대화 흐름은 통과, 기존 세 조합이 draft-and-context 단계 실패 |

새 댓글 textarea가 추가돼 기존 `locator('textarea')`가 두 입력을 찾았다. `textarea[name=content]`로 대상을 명확히 했다. 새 기능의 성공으로 기존 실패를 덮어쓰지 않고 최종 회귀 확인 전 완료 처리하지 않는다.

API에서 확인한 동작: 요청자 author/role 위조 입력 무시, 문자열 @이름만으로 멘션 생성 안 됨, 내부 작성 403·내부 내용/총계 비노출, 타 요청자/타 프로젝트 404, 프로젝트 밖·잘못된 멘션 400과 댓글 무기록, 공개되지 않은 참여자 멘션 403, 중복 ID는 1개, 담당자 변경 후 작성자 ID/구분 유지, 시스템 이력, 댓글 길이/공개 범위/페이지 검사.

브라우저 새 대화 검사는 Admin 멘션 선택/공개 답변·별도 내부 메모·Widget 내부 미노출/공개 답변·문자열 HTML 비실행·의뢰자/참여자/시스템 배치·명시적 새로고침 후 새 댓글과 미전송 초안 유지·320px 화면을 확인했다.

알림은 작업 7의 후속 범위다. 댓글 POST는 계약에 재시도 키가 없어 응답 유실 뒤 수동 재시도 시 중복될 수 있다. UI는 저장 여부를 먼저 새로고침으로 확인하도록 알리며 자동 재전송하지 않는다. 동시 부하·전체 업무 E2E·BoilerOps 연동은 수행하지 않았다.

선택자 수정 뒤 전체 빌드·테스트 타입·API 6개·Widget 브라우저 6개·CRUD 회귀 6개·실제 비밀값 대조·구조 검사가 모두 종료 코드 0으로 통과했다. 이어 내부 메모 작성 중 공개 탭으로 이동해도 작성 범위를 유지하고, 저장 중 입력 변경에 따른 초안 손실을 막도록 보완했다. SDK destroy는 AbortSignal로 이벤트를 해제하고 초안/미리보기 DOM을 비운다. 보존한 이전 선택 버튼을 누르더라도 호스트 클릭을 가로채지 않는 회귀 검사도 추가했다. 이 마지막 보완의 재검증 후 완료 처리한다.

## 최종 검증

기존 해시 매니페스트와 모든 실행 리소스를 검증한 뒤 실행했다. 테스트용 이전 버튼을 활성화한 후에도 destroy로 해제한 이벤트가 다시 동작하지 않도록 검사 강도를 보완했다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build` | 0 | contracts·Widget·API·Admin 전체 빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/comments.test.ts tests/widget.test.ts tests/feedback.test.ts` | 0 | 연결된 테스트/서버 타입 검사 |
| `npm run test:comments` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run test:widget` 선택자 수정 후 | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run test:feedback` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run verify` | 0 | 27개 구조 검사 |
| 공개 범위/종료 정리 보완 후 전체 빌드·Widget 브라우저 | 각각 0 | 내부 초안의 범위 유지·종료 후 호스트 클릭 차단 없음 포함 |
| `npm run build -w @feedback-hub/widget`, 테스트 타입 검사·Widget 브라우저 최종 | 각각 0 | 마지막 DOM 정리 보완 포함 6 tests, 6 pass |
| `npm run check:client-secrets` 최종 빌드 후 | 0 | 산출물 5개에서 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| 이전 버튼 활성화 후 `npm run test:widget` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |

요청자 내부 메모 차단·명시적 ID 멘션 검증·UI 분리 및 실제 대화 흐름의 완료 기준을 확인했으므로 작업 6을 완료 처리한다. 다음은 작업 7 알림이다. 기존 파일/데이터 삭제 없음.

문구 혼용을 바로잡은 뒤 프로젝트 소스·문서·테스트·스크립트 텍스트의 한자/일본어 문자 검사도 종료 코드 0, 일치 0개였다. 외부 의존성과 생성 빌드 파일은 이 표기 검사 범위에서 제외했다.
