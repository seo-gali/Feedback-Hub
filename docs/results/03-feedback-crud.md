# 작업 3 피드백 CRUD 검증

> 완료. 2026-11-21 실제 PostgreSQL/API·Chrome 검증 및 전체 빌드·타입·인증 회귀·실제 비밀값 대조가 통과했다. 전체 업무 E2E는 후속 작업이다.

## 구현 범위

- `apps/api/src/feedback.ts`: 접수·목록·상세·관리자 변경 API. 요청자 본인/프로젝트 범위, 필터·리터럴 검색·페이징, 서버 소유 필드, 동일 제출 중복 방지, version 409, 단일 담당자 검증과 이벤트 저장.
- `apps/api/src/http.ts`, `auth.ts`, `app.ts`: UUID/객체/문자열 검증 및 기존 인증·CSRF·프로젝트 관리자 가드 연결. 기존 DB 트랜잭션 함수 재사용.
- `apps/admin/src/FeedbackBoard.tsx`, `App.tsx`, `styles.css`: 프로젝트 필터·목록·상세·등록·담당자/상태 변경과 반응형 UI. 명시적 새로고침으로 상세 버전도 재조회한다.
- `packages/contracts/src/index.ts`, `docs/contracts/api.md`: 응답 타입과 목록 계약 명시.
- `tests/feedback.test.ts`, `package.json`: 실제 PostgreSQL/API 및 Chrome 대상 검사 명령 추가. 기존 테스트 fixture 재사용.

의존성·버전·lock·SQL·인증 방식·DB 구조 변경 없음. 기존 파일·계정·데이터 삭제 없음. 테스트 전용 세 계정·두 프로젝트·피드백은 외부 트랜잭션 안에서만 유지하고 종료 시 롤백한다. 실제 관리자 비밀번호·JWT 비밀키·토큰 값을 출력하지 않는다.

## 실행 기록

모든 npm 실행 전에 기존 외부 파일 6395개의 크기·SHA-256을 검증했다. 브라우저 실행 전에는 Chrome 파일 273개도 검증했다. 매니페스트와 기대 해시는 작업 2의 기록을 유지했다.

```powershell
& .\scripts\verify-external-resources.ps1 -ManifestPath .\docs\results\02-external-resource-hashes.json -ExpectedManifestSha256 D616F32F268911741C89DF42A58667846880691025ACEF1BB55935CAFD09DE19
& .\scripts\verify-external-resources.ps1 -ManifestPath .\docs\results\02-browser-resource-hashes.json -ExpectedManifestSha256 521CAF7B772844921E001C661A33DDED7C9C5EEBD5B877292BC1AB776EF2C252
```

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run build` 최초 | 0 | contracts·Widget·API·Admin TypeScript 및 Vite 빌드 통과 |
| `npm run test:feedback` 최초 | 0 | 6 tests, 6 pass, 0 fail, 0 skipped. API 하위 검사 4개와 실제 Chrome 하위 검사 1개, 상위 포함 |
| `npm run build` 회귀 검사 전 | 0 | 최신 API·Admin 변경을 포함한 전체 빌드 통과 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/feedback.test.ts tests/auth-remaining.test.ts` 최초 | 2 | 새 브라우저 테스트 지역 변수의 TS7022 타입 추론 오류. 테스트 browser 변수에 Browser 타입을 명시하고 재검증한다. 이후 명령은 실행 전 중단 |
| 같은 타입 검사 두 번째 | 2 | Browser 변수만 명시해도 지역 context/page/응답 추론 오류 지속. 해당 Playwright 타입을 직접 명시하도록 보완. 이후 명령 미실행 |

확인한 동작:

- 서버에서 요청자·접수 상태·미배정·버전 1 결정, query/hash 제거, 임의 environment 배제, 본문 줄바꿈/공백 보존.
- 같은 client_submission_id 재전송은 동일 피드백 ID·생성 이벤트 1개 유지.
- 비인증 접근 401, 타 요청자/프로젝트 상세 404, 타 프로젝트 목록/접수 403, 사용자 ID 필터 위조로 범위 확장 불가.
- 일반 구성원과 JWT 요청자의 PATCH 403, 타 프로젝트 담당자와 배열 담당자 거부, 관리자의 단일 배정/해제 성공.
- 오래된 expected_version은 409이며 이벤트를 추가하지 않음. 실제 변경만 버전 증가, 변경 없는 재저장은 버전/이벤트 유지.
- 유형·상태·담당자·검색 필터, `%`/`_` 리터럴 검색, 페이징 중복 방지, 잘못된 페이지/UUID/상태/NUL 입력 거부.
- 실제 Admin 브라우저의 등록→상세→상태/담당자 변경 성공. 일반 구성원에게 편집 폼이 없고 강제 HTTP 변경도 403. 320px에서 페이지 가로 넘침 없음.

최초 브라우저 검사에서 pg가 단일 테스트 연결의 동시 query 호출에 대한 DeprecationWarning을 출력했다. 종료/검사 실패는 아니며 운영 pg Pool 사용과 별개로 격리 fixture의 단일 연결을 공유하기 때문에 발생했다. 경고를 숨기거나 현재 pg 버전을 변경하지 않았다.

동시 부하/여러 DB 연결의 경쟁 테스트는 수행하지 않았다. 검사한 409는 실제 저장 이후 오래된 버전으로 재요청한 경우다. 댓글·알림·재요청·캡처·ZIP 전체 업무 E2E 및 별도 BoilerOps 회귀는 후속 작업이다.

## 최종 재검증

위 두 해시 검증을 통과한 뒤 다음 명령을 순서대로 실행하고 각 실패 시 이후 실행을 중단하도록 했다. 세 번째 타입 검사는 지역 Playwright 변수들의 구체 타입을 명시한 뒤 통과했다. 앱 빌드는 앞서 최신 소스 기준으로 성공했으며 이후 앱 소스를 변경하지 않았다.

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| 위 `tsc --noEmit ... tests/feedback.test.ts tests/auth-remaining.test.ts` | 0 | 테스트 및 연결된 서버 타입 검사 통과 |
| `npm run test:auth` | 0 | 13 tests, 13 pass, 0 fail, 0 skipped |
| `npm run test:auth:remaining` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped; 실제 세 계정 브라우저 검사 포함 |
| `npm run test:feedback` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped; 새로고침 상세 재조회 변경 포함 |
| `npm run check:client-secrets` | 0 | 새 Admin·Widget 산출물 5개, 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사. 기능 검사와 구분 |

작업 3 완료 기준인 요청자 본인 목록·관리자 단일 담당자 지정·version 충돌 409를 실제 API에서 확인했으므로 완료 처리한다. 작업 4의 공통 Widget 구현을 이어서 진행한다. 환경 검사·기존 설치·마이그레이션·실제 관리자 생성은 이번 변경으로 영향을 받지 않아 불필요하게 반복하지 않았다.
