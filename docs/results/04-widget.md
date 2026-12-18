# 작업 4 공통 Widget 검증

> 작업 4 완료. 2026-11-22 실제 HTTP/API/PostgreSQL·Chrome 기능 검사 및 최종 빌드·타입·비밀값 대조 통과. 캡처·첨부·댓글·재요청은 후속 작업이다.

기존 인증·DB·SDK 공개 인터페이스를 유지해 Shadow DOM 작성 폼·전송 전 텍스트/유형/문제 화면 경로 미리보기·내 피드백 조회를 연결했다. 문제 위치는 현재 pathname·호스트 screenId 기준이며 DOM 요소/좌표·이미지 수집은 작업 5 범위다. 호스트는 로그인 후 init, 로그아웃/해제 시 destroy를 호출한다. 캡처·첨부·댓글/재요청 전체는 미완료다.

## 실행 기록

작업 2에 기록된 npm/도구 6395개와 Chrome 273개 매니페스트 및 파일 해시를 실행 직전 검증했다. 새로운 외부 리소스 다운로드·의존성 추가·버전·lock·SQL 변경과 기존 데이터/파일 삭제는 없다.

| 명령 | 종료 코드 | 결과·조치 |
|---|---:|---|
| `npm run build -w @feedback-hub/widget` 최초 | 0 | TypeScript·ESM/IIFE 빌드 통과 |
| 같은 Widget 빌드, 미리보기 유형·IIFE 진입점 보완 후 | 0 | ESM/IIFE 빌드 통과 |
| `npm run test:widget` 최초 | 1 | React 검사용 가상 entry를 Vite 라이브러리 빌드에서 찾지 못해 브라우저 실행 전 중단. 기존 생성물의 성공으로 대체하지 않음 |
| `npm run test:widget` 실제 entry 보완 후 | 1 | 4 tests, 0 pass, 4 fail(상위 포함). HTML/IIFE·React/IIFE·HTML/ESM 모두 setup 실패. React는 TimeoutError, 나머지는 Error. 단계 구분을 세분화해 진단하며 완료로 표시하지 않음 |
| 테스트 타입 검사 `tsc --noEmit ... tests/widget.test.ts` | 0 | 타입 검사 통과 |
| Widget 재빌드 후 단계별 브라우저 검사 | 1 | 빌드 0, 브라우저 4 tests 모두 실패. HTML 두 번들은 mount-html, React는 wait-launcher 실패. 비밀값 대신 실행 파일의 오류 위치 숫자만 추가해 마운트 원인 진단 |
| 마운트 위치 진단 추가 후 `npm run test:widget` | 1 | 같은 4 tests 실패, SDK 파일의 stack 위치 없음. 테스트 런너가 직렬화한 중첩 함수의 변환 helper 참조 가능성을 분리하기 위해 브라우저 설정 함수를 순수 JS fixture로 옮김 |
| 순수 JS 설정 fixture 적용 후 `npm run test:widget` | 1 | 마운트·입력·닫기/재열기·미리보기 단계는 모두 통과. 세 호스트/번들 조합이 token-error-and-retry 구간에서 TimeoutError. 상위 포함 4 tests 실패. API 주소를 격리된 실제 테스트 서버로 직접 설정하고 가짜 502에도 CORS 응답을 명시해 재시도 검사를 분리 |
| 격리 API 직접 연결 후 `npm run test:widget` | 1 | 인증 함수 실패와 가짜 HTTP 오류 표시는 통과. 세 조합 모두 retry-success 단계 TimeoutError. 4000/5174 HTTP 상태 검사도 현재 연결 불가였으나 이를 재시도 실패의 확정 원인으로 처리하지 않음. 응답 상태 코드와 고정된 UI 오류 문구만 진단에 추가 |
| 응답 코드 진단을 추가한 `npm run test:widget` | 1 | 세 조합 모두 502 뒤 정상 전송 응답을 받지 못하고 네트워크 오류 문구를 표시, 인증 호출은 3회. 실제 API 응답이 없었으므로 성공 처리하지 않음. 문서/SDK 제공을 브라우저 응답 가로채기에서 실제 loopback HTTP 테스트 서버로 전환하여 네트워크 흐름 검증 |

테스트 진입점을 저장소 안의 `tests/fixtures/widget-react-host.ts`로 명시했다. 별도 서비스나 `apps/demo`를 생성하지 않으며 메모리에서 빌드한 테스트용 React 호스트와 실제 동일 SDK 번들을 브라우저에서 검증한다. 테스트는 무작위 전용 자격 증명과 외부 DB 트랜잭션을 사용하고 종료 시 롤백한다. 실제 비밀값을 로그/문서에 출력하지 않는다.

## 실제 HTTP 전환 후 기능 검사

브라우저 설정 함수를 소스 JS로 로드한 뒤 초기화는 통과했다. 이어서 테스트 HTML과 SDK를 실제 loopback HTTP 서버에서 제공하자 API 정상 응답까지 통과했다. 앞선 SDK stack 위치가 없는 마운트 오류와 가상 문서에서 발생한 네트워크 실패를 제품의 구현 성공으로 대체하지 않고 위 실패 기록에 보존했다. 이전 브라우저 내부 네트워크 실패 원인까지 확정했다고 주장하지 않는다. 브라우저 보안 옵션·CORS 운영 설정·전역 설정은 완화하지 않았다.

- 명령: 기존 두 해시 검증 후 `npm run test:widget`.
- 종료 코드 **0**, **4 tests, 4 pass, 0 fail, 0 skipped** (상위 + 하위 3개).
- 하위 조합: 일반 HTML/IIFE, React/IIFE, 일반 HTML/ESM. React·HTML은 동일한 dist IIFE 파일을 사용했다.
- 실제 브라우저→별도 loopback 테스트 API→실제 PostgreSQL 흐름을 사용했다. 의도한 최초 502만 가로채며 정상 응답은 API가 직접 처리했다.
- 마운트 시 토큰 자동 요청 없음, 중복 초기화 후 위젯 1개, 키보드 열기/ESC 닫기/재열기 시 초안 유지, screenId/appVersion 갱신 확인.
- 제목의 HTML 문자열은 텍스트로 표시되어 img가 생성되지 않음. 유형/본문/경로 미리보기와 query/hash 제외를 확인.
- getToken 실패의 내부 메시지 비노출, 502 표시와 같은 제출 ID의 재전송 후 실제 접수 성공·폼 초기화 확인.
- API 도메인에 테스트 쿠키를 심어 둔 상태에서도 SDK 요청의 전체 헤더에 쿠키가 없음을 확인.
- 본인 목록/상세, Shadow DOM의 호스트 CSS 격리, 320px 패널 및 문서 가로 넘침 없음 확인.
- 토큰을 기다리는 도중 destroy를 2회 호출하고 지연 토큰을 반환해도 추가 POST 없음·DOM 제거 확인.

전체 빌드·테스트 타입 검사·새 산출물 실제 비밀값 대조를 추가로 확인한 뒤 작업 4를 완료 처리한다.

## 최종 검증

작업 2의 기대 매니페스트 SHA-256을 유지해 외부 파일 6395개·Chrome 273개를 실행 직전 대조한 후 아래 명령을 순서대로 실행했다. 각 명령의 실패 시 후속 실행을 중단하도록 했으며 전체 종료 코드는 0이다.

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| `npm run build` | 0 | contracts·Widget·API·Admin 전체 TypeScript 및 Vite 빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/widget.test.ts` | 0 | 새 테스트/연결된 서버 타입 검사 |
| `npm run test:widget` | 0 | 4 tests, 4 pass, 0 fail, 0 skipped |
| `npm run check:client-secrets` | 0 | Admin·Widget 산출물 5개에서 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |

변경 파일은 `packages/widget/src/index.ts`, `tests/widget.test.ts`, `tests/fixtures/widget-react-host.ts`, `tests/fixtures/widget-browser-setup.js`, `tests/helpers/isolated-api.ts`, `package.json`, SDK 계약과 결과 문서다. fixture의 origin 기본값은 유지하고 테스트 전용 실제 HTTP 호스트 origin을 지정할 수 있도록 했다. 기존 설치·관리자 생성·마이그레이션·성공 인증 전체 검사는 영향이 없어 반복하지 않았다. 삭제 항목 없음.

작업 4 완료 기준인 동일 SDK의 React/일반 HTML 사용과 중복 마운트 방지·컨트롤러 갱신/정리를 확인했다. 실제 BoilerOps 로그인/연동, 캡처·첨부·전체 업무 E2E는 아직 수행하지 않았다. 작업 5로 진행한다.
