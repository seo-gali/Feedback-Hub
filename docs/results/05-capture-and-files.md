# 작업 5 화면 수집·파일 검증

> 작업 5 완료. 실제 API·Chrome·전체 빌드·타입·인증/CRUD 회귀와 실제 비밀값 대조 통과. DOM 기반 수집의 한계는 아래와 같이 유지하며 전체 업무 E2E와 BoilerOps 연동은 후속 작업이다.

## 변경 범위

- `packages/contracts/src/snapshot.ts`: 정적 노드/속성/스타일 허용 목록, 입력·민감/숨김 영역·실행 코드·외부 자원 제거, 흔한 토큰/이메일/개인정보 패턴 마스킹과 제한된 HTML/CSP 생성. 사용자 자료는 서버에서 다시 검증한다.
- `apps/api/src/images.ts`, `files.ts`, `app.ts`, `feedback.ts`: PNG/JPEG/WebP 형식·크기·시그니처/구조 경계 검증과 메타데이터 제거, 비공개 배타 파일 생성, SHA-256 DB 기록, 다운로드 전 경로·파일·해시 검증, 객체/공개 범위·개수·전체 용량 검사. 상세 응답에 허용된 자료 메타데이터 추가.
- `packages/widget/src/capture.ts`, `index.ts`: 명시적 수집, 문제 요소/영역 선택, DOM 기반 부분 이미지·rrweb 구조, 직접 이미지의 재인코딩, 미리보기/수동 마스킹·DOM 제외·검토 확인, 접수 후 화면 전송의 부분 실패와 파일만 재시도.
- `apps/admin/src/EvidenceViewer.tsx`, `FeedbackBoard.tsx`, `api.ts`, `styles.css`: 파일/이미지/DOM 조회, sandbox="" 정적 HTML iframe, 이미지 복원 오류 표시, 권한 다운로드와 미리보기 메모리 정리.
- `tests/snapshot.test.ts`, `files.test.ts`, `widget.test.ts`, `tests/helpers/isolated-api.ts`, `package.json`: 단위/API/실제 브라우저 검사. 테스트 저장 경로와 두 loopback 호스트 출처는 테스트 fixture에서만 지정한다.

신규 의존성·패키지 버전·lock·인증 방식·SQL·DB 구조 변경 없음. rrweb-snapshot은 기존 설치/선언을 그대로 사용했다. 기존 파일·계정·데이터 삭제 없음. 테스트 DB 데이터는 트랜잭션 롤백하며 새로 생성한 `.local/storage-test-*` 검증 자료는 보존한다. 애플리케이션의 정상 파일을 초기화/삭제하지 않았다.

## 검증 명령과 실제 결과

실행 직전 기존 npm/도구 6395개와 브라우저 실행 시 Chrome 273개 해시를 검증했다. 매니페스트 기대값은 작업 2의 기록을 유지했다. 설치된 rrweb 타입 정의를 참조하기 전에도 매니페스트·해당 파일의 SHA-256을 대조했다. 새 외부 다운로드는 없다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build -w @feedback-hub/contracts` + `node node_modules/tsx/dist/cli.mjs --test tests/snapshot.test.ts` | 각각 0 | 정적 DOM 보안/제한 2 tests, 2 pass |
| `npm run build -w @feedback-hub/api` | 0 | 새 파일 API 타입 검사 통과 |
| contracts/API 재빌드 후 `npm run test:files` | 0 | 7 tests, 7 pass, 0 fail, 0 skipped (API 상위/하위 4 + DOM 2) |
| `npm run build -w @feedback-hub/widget` | 0 | 캡처 연동 ESM/IIFE 빌드 통과 |
| `npm run build` | 0 | contracts·Widget·API·Admin 전체 빌드 통과 |
| 전체 빌드 후 `npm run test:widget` 초기 | 0 | 5 tests, 5 pass, 0 fail, 0 skipped. 기존 세 조합과 새 화면 자료 브라우저 검사 포함 |

실제 API에서 PNG/JPEG/WebP 업로드·정규화 바이트의 크기/해시 일치 다운로드·같은 파일 재시도 중복 방지를 확인했다. 검토 확인 누락, SVG 위장/형식 불일치/잘림, 10 MiB 초과, 10개 초과, 타 요청자/타 프로젝트, 요청자의 internal 지정 및 내부 첨부 다운로드를 거부했다. DOM/HTML의 민감 영역·이벤트 제거, 반복 snapshot ID, 자료 실제 존재 조건과 변조 후 409도 확인했다.

초기 브라우저 검사에서 민감 영역의 실제 캡처 픽셀 검정 마스킹, DOM에서 테스트 민감/입력/이메일 제외, 검토 전 전송 차단, 이미지 업로드만 503인 부분 실패 표시, 피드백 POST 재실행 없이 화면 자료 재시도 후 성공, 직접 이미지 접수를 확인했다. Admin의 실제 이미지 디코딩, sandbox/no-referrer HTML 열람·부모에서 iframe 문서 접근 차단, DOM 조회와 실제 파일 다운로드도 통과했다. 이후 수동 드래그 마스킹·문제 요소 선택/영역 캡처 및 총량 경계 검사를 보강해 최종 재검증 중이다.

## 한계와 보존 정책

- DOM 기반 이미지는 배치·폰트·줄바꿈/차트/WebGL/외부 이미지가 원본과 다르거나 누락될 수 있어 항상 부분 수집으로 표시한다. 자동 픽셀 복제 성공으로 처리하지 않으며 직접 이미지 첨부 대체를 제공한다.
- 직접 이미지도 민감 영역 검토·수동 마스킹·PNG 재인코딩을 거친다. 서버 저장 시 메타데이터를 제거하므로 원본 파일 바이트 그대로 보존하는 기능이 아니다.
- 자동 패턴 검사는 모든 개인정보/임의 비밀을 인식하는 보장이 아니다. host의 data-feedback-private 및 사용자 최종 검토가 필요하며 DOM 자료 자체를 제외할 수 있다. 수동 이미지 마스킹이 DOM 텍스트를 바꾸지는 않는다.
- 서버는 형식/시그니처·구조 경계·화소를 검사하며 모든 손상 이미지의 완전한 디코딩을 보장하는 코덱은 추가하지 않았다. Admin 복원 오류를 별도로 표시한다.
- 비공개 저장 경로는 이 로컬 구현에서 프로젝트 `.local` 하위이며 정적 웹 루트로 제공하지 않는다. 각 다운로드/참조 때 저장 해시를 재검증한다. 기존 저장 파일의 자동 만료·삭제는 하지 않는다.
- DB COMMIT 결과가 불확실하면 새 파일을 보존한다. 결과 미확정 상태에서 파일을 삭제해 실제 커밋 자료를 잃지 않도록 한 처리이며, 보존된 고아 파일의 운영 정리 정책은 별도 확정 대상이다.
- 단일 테스트 DB 연결을 공유한 병렬 UI 조회에서 pg@8 DeprecationWarning이 출력됐다. 검사 실패가 아니며 경고를 숨기거나 pg 버전을 변경하지 않았다. 다중 연결의 동시 부하/운영 성능 측정과 전체 업무 E2E·BoilerOps 회귀는 아직 수행하지 않았다.

## 최종 검증 결과

기존 두 외부 리소스 매니페스트/파일 검증을 통과한 후 아래 명령을 순서대로 실행했다. 실패 시 이후 명령을 중단하도록 했으며 전체 종료 코드는 0이다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build` | 0 | contracts·Widget·API·Admin 전체 빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/widget.test.ts tests/files.test.ts tests/feedback.test.ts tests/auth-remaining.test.ts` | 0 | 연결된 테스트/서버 타입 검사 |
| `npm run test:files` | 0 | 7 tests, 7 pass, 0 fail, 0 skipped |
| `npm run test:widget` | 0 | 5 tests, 5 pass, 0 fail, 0 skipped |
| `npm run test:auth` | 0 | 13 tests, 13 pass, 0 fail, 0 skipped |
| `npm run test:auth:remaining` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run test:feedback` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run check:client-secrets` | 0 | 최신 산출물 5개에서 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |

총 37개 통과. 수동 드래그 후 픽셀 검정 처리, 문제 요소 선택 후 영역 캡처/대상 기록, 부분 수집 표시, 이미지 복원/DOM/격리 HTML 열람과 다운로드를 실제 브라우저에서 확인했다. 전체 30 MiB 경계는 기존 합계가 한도인 테스트 DB 메타데이터를 준비해 추가 업로드가 413인지 확인했으며 실제 30 MiB 파일 전송 부하 시험으로 주장하지 않는다.

파일 보안·누락/부분 실패 표시·HTML 격리·Admin 열람의 작업 5 완료 기준을 확인했으므로 완료 처리한다. 다음은 작업 6 공개/내부 댓글·멘션이다. 삭제 항목 없음.
