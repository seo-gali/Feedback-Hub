# 작업 9 ZIP·수동 수정 증빙 검증

> 작업 9 완료. 실제 ZIP/API·브라우저·파일/댓글 회귀 30개와 전체 빌드·타입·실제 비밀값 대조 통과. 전체 업무 E2E는 작업 10에서 별도 수행한다.

## 변경 범위

- API: handoff.ts, zip.ts, redaction.ts 및 기존 app/files 연결. 공개 자료만 ZIP에 넣고 저장 바이트를 기존 SHA-256과 대조한다. DOM/HTML은 안전한 파생본을 생성하고 ZIP 카탈로그에 파생 바이트의 크기·해시를 기록한다. 저장 원본/기대 해시는 유지한다. 표준 UTF-8·CRC32 비압축 ZIP, 헤더 포함 40 MiB 한도다.
- Admin: EvidenceEditor.tsx, ReviewedImage.tsx, 기존 EvidenceViewer/api/styles 및 공통 증빙 타입. 전후 이미지 최종 검토·드래그 마스킹, 내부 기본값, 수동 원인/변경/명령·결과/커밋/답변 초안 기록. ZIP 전체 SHA-256이 응답 헤더와 일치한 경우에만 다운로드한다.
- 검사: tests/zip.test.ts, handoff.test.ts, widget.test.ts, helpers/archive.ts, fixtures/read-zip.ps1. Windows .NET ZipArchive로 실제 해제해 파일별 크기·해시와 한글 경로를 확인한다. check-source-language.mjs와 check:language를 빌드 앞에 연결해 한국어 문서/소스의 잘못된 문자 혼입을 검사한다.
- 기술 스택·인증·SQL 001~003·DB 구조·의존성 버전·lock 변경 없음. 기존 소스·사용자 데이터 삭제 없음. 테스트 데이터는 외부 트랜잭션을 롤백하고 새 테스트 파일만 .local에 보존했다. 신규 외부 리소스 수신 없음.

## 실행 명령·실패 이력

실행 전 기존 매니페스트의 기대 해시로 외부 파일 6395개와 Chrome 273개를 검증했다. 명령은 작업 2 결과에 기록된 verify-external-resources.ps1 두 호출과 동일하다. 도구·패키지 원본 배포처의 진위를 새로 인증한 것은 아니다. 상세 실행 출력과 종료 코드는 .local/task9-checks.log에 보존했다.

| 명령 | 종료 코드 | 실제 결과·조치 |
|---|---:|---|
| 이전 빌드 로그 존재 확인 | 1 | task9 로그가 아직 없어 이전 빌드 성공으로 처리하지 않음 |
| 최초 해시 검증·조건부 빌드 호출 | 0 | 해시 검증만 실행됨. PowerShell 스크립트 뒤 LASTEXITCODE를 잘못 재사용해 빌드가 실행되지 않은 것을 확인. 후속 호출에서 조건을 고쳐 실제 빌드 수행 |
| npm run build | 0 | 표기 검사·contracts·Widget ESM/IIFE·API·Admin 전체 빌드 |
| npm run test:handoff 최초 | 1 | 8 tests 중 6 pass, 2 fail(상위 포함). HTML CSP의 이스케이프된 따옴표를 테스트가 원문과 비교한 오류 |
| npm run test:handoff 수정 후 | 0 | 8 tests, 8 pass, 0 fail, 0 skipped. 실제 Chrome의 CSP 속성·실행 요소 제거·외부 요청 0도 추가 확인 |
| npm run test:widget 최초 | 1 | 9 tests 중 7 pass, 2 fail(상위 포함). 새 증빙 입력 영역의 320px 가로 넘침. ZIP·새 증빙 브라우저 검사는 통과했으나 전체 통과로 처리하지 않음 |
| npm run build 수정 후 | 0 | 증빙 그리드 열을 minmax(0,1fr)로 고치고 자식 최소 너비를 제한한 전체 빌드 |
| node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/zip.test.ts tests/handoff.test.ts tests/widget.test.ts | 0 | 새 검사·헬퍼·서버 테스트 타입 확인 |
| npm run test:widget 수정 후 | 0 | 9 tests, 9 pass, 0 fail, 0 skipped. 기존 320px 배치·입력 초안·대화/알림/상태 회귀 포함 |
| npm run test:files | 0 | 7 tests, 7 pass |
| npm run test:comments | 0 | 6 tests, 6 pass |
| npm run check:client-secrets | 0 | 최신 산출물 5개, 실제 서버 비밀값 5종 미검출. 값 출력 없음 |
| npm run verify | 0 | 필수 파일 27개 구조 검사. 기능 통과 판정과 구분 |
| PostgreSQL TCP·API health·Admin HTTP | 0 | 55432 연결 성공, health/Admin 각각 HTTP 200. 사용자가 기존 중지 컨테이너를 시작한 뒤 상태 유지 확인 |

## 실제 확인한 동작과 한계

[원출력 로그](09-validation.log): 17,756 bytes, SHA-256 F1244F88A8A95F37321E26FEEFED3F60A93F24DFB4C83B32A8D6ED64C6E9D0BA. 프로그램에서 실제 서버 비밀값의 알려진 표현 미검출을 확인한 뒤 원본 로그와 같은 바이트로 보존했다(종료 코드 0). 로그는 기존 실패와 최종 성공을 함께 포함한다.

요청자/미인증/다른 프로젝트의 ZIP·증빙 접근 차단, 공개 자료/댓글만 포함, 내부 첨부·메모·비밀값·사내 절대 경로·URL 쿼리 제외, JSON schema_version=1 및 ZIP 경로·파일 크기/해시 일치, 한글 이름·경로 이탈/중복·크기/개수 한도 거부를 확인했다. 저장 파일 변조 시 ZIP/증빙 409이며 기존 기대 해시와 성공 내보내기 이벤트 수를 바꾸지 않았다.

수동 증빙 등록은 같은 피드백의 실제 이미지 무결성을 검사하며 원문/댓글/version을 유지했다. 브라우저는 이미지 검토 미확인 시 저장을 막고 드래그 마스킹 후 검토·전후 이미지 업로드·수동 기록·ZIP 다운로드를 수행했다. 잘못된 ZIP 해시 헤더를 주입한 응답은 오류로 표시하고 다운로드 이벤트가 발생하지 않았다. 답변 초안으로 공개 댓글이 생기지 않음을 확인했다.

이 검사는 테스트 전용 무작위 자격 증명과 로컬 DB를 사용했다. Hub가 사용자의 수동 검증 내용/커밋 진위를 인증하거나 외부 코드를 수정한 것은 아니다. 임의 이미지의 문자 OCR·전 개인정보 자동 탐지·부하/다중 연결 경쟁·BoilerOps 회귀는 미검증이다. 단일 연결 테스트 어댑터의 pg 동시 query 경고는 남아 있으며 숨기지 않았다. DockSlate CLI 접근 거부 125의 내부 원인은 미확정으로 유지한다.
