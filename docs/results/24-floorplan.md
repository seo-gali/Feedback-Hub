# 피드백 허브 인터랙티브 아키텍처 지도

2026-12-05 KST. [인터랙티브 지도](../../floorplan/index.html)는 브라우저에서 열리는 독립 HTML 파일이다. [구성 및 흐름](../../floorplan/architecture.json)과 [파일·요청 설명](../../floorplan/descriptions/)을 Floorplan으로 빌드했다.

- 현재 허브 코드의 상위 구성 8개와 하위 구성 23개, 파일 97개, 서버 요청 경로 24개에 한국어 이름과 설명을 작성했다. 연결은 222개다.
- 제보 접수, 담당자 답변과 알림, 개발 인수인계의 세 흐름과 한국어 안내 투어를 넣었다. 연동 서비스는 별도 저장소와 연결되는 경계로 표시했다.
- 코드와 실행 설정, 인수인계 양식 등 직접 관련된 자료를 지도에 넣었다. 자료 유형으로 분류된 주석 기준 JSON 파일 두 개는 지도 범위에서 제외했다. 실제 환경 변수 파일, 기존 첨부·백업, 외부 저장소 복제본은 스캔 입력에 포함하지 않았다.
- 구성 이름, 파일·요청 설명, 연결 설명, 투어와 흐름은 한국어다. 플러그인의 기본 조작 메뉴와 기술 식별자는 원래 표기를 사용한다.

## 검증

| 실행 | 결과 |
|---|---|
| `Get-FileHash`로 Floorplan 0.11.0 배포 목록의 파일 대조 | 종료 0. 기대 SHA-256과 55개 일치. [출처·크기·해시](24-floorplan-resources.json) |
| `node <Floorplan>/scripts/status.mjs <프로젝트>` | 종료 0. 기존 지도 없음 |
| `node <Floorplan>/scripts/scan.mjs <선별한 소스 사본> --out floorplan/.cache/scan.json --unattended` | 종료 0. 원본과 해시가 일치하는 파일 99개와 서버 요청 24개를 스캔 |
| `node <Floorplan>/scripts/describe.mjs <프로젝트>` | 종료 0. 파일과 요청 설명 작성용 목록 생성 |
| `node <Floorplan>/scripts/build.mjs <프로젝트> --agent codex --unattended` | 종료 0. 한국어 설명 파일 97/97개, 요청 24/24개, 구성 31/31개. 미배정 0개 |
| Playwright 브라우저 검증 | 한국어 투어 전환, 흐름 세 개 표시 및 답변 흐름 재생, 파일·서버 요청 검색과 상세 열기 통과. 2,048px와 390px에서 가로 넘침 없음. 화면 오류 및 외부 요청 0건 |

재현용 브라우저 검증은 [검증 스크립트](../../floorplan/.cache/verify-browser.js)와 [실행 결과](../../floorplan/.cache/browser-verification.json)에 저장했다. 프로젝트 루트에서 `node floorplan/.cache/preview.cjs`를 실행하고 표시된 주소를 Playwright로 연 뒤 검증 스크립트를 실행한다. 미리보기는 지도 파일만 제공한다. 지도 자체는 서버 없이 열 수 있다.

Floorplan의 정적 점검은 요청 경로 24개와 지도 대상 파일 97개를 검사했고 보고된 항목이 없었다. 이번 실행은 지도 검증 범위이며 실제 피드백 업무나 외부 연동의 재검증은 수행하지 않았다. 지도 폴더에는 플러그인이 만든 Git 제외 규칙이 있다.

지도 SHA-256 `2a60a0c4b191ff26ebd7cbc8a8dba2adcc972b4363e2abe7da6d9f19976901b1`.
