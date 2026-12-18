# BoilerOps 연동 승인 후 실행 기록

> 최초 별도 checkout 시도의 실패 이력이다. 이후 사용자 제공 ZIP에서 구현·PyJWT 설치·실제 브라우저 연동을 진행한 최신 상태는 [후속 결과](12-boiler-ops-archive.md)를 따른다. 아래 당시 실패는 보존하며 기존 Hub 작업 1~10 성공 기록도 유지한다.

## 준비된 별도 작업 공간

- 위치: C:/Users/Public/Documents/ESTsoft/CreatorTemp/boiler-ops-feedback-integration-20261122
- 원본: D:/01_Programming/08_AI/Agent/boiler-ops-agent
- Git 기준: 36186b58e965cff0bae0e8cbb6191433bcba2cc0
- 별도 브랜치: feedback-hub-integration
- 원본 추적 파일의 미커밋 변경 없음. 원본 소스·환경 파일·데이터·컨테이너·볼륨은 변경하지 않았다.
- 독립 로컬 clone을 만들었으며 원본의 .env/.env.security/실제 CSV/가상 환경은 복사하거나 읽지 않았다. pyvenv.cfg의 런타임 경로·버전과 설치 패키지 이름만 확인했다.

## 명령·실제 종료 상태

| 명령·동작 | 종료 코드/상태 | 실제 결과 |
|---|---|---|
| 기존 boiler-ops-review-hashes.json 대조 | 0 | 로컬 소스 10개 SHA-256 일치 |
| Git 실행 파일 경로 진단 최초 | 1 | mingw64/bin/git.exe 미존재. 실제 설치는 ucrt64임을 확인. 기존 기대 해시를 덮어쓰지 않고 새 도구 기준선을 작성 |
| boiler-ops-tool-hashes.json 대조 | 0 | 사전 설치 Git 실행 파일 4개·uv 1개 크기/SHA-256 일치 |
| git -C 원본 status --short --untracked-files=no | 0 | 출력 없음, 추적 파일 변경 없음 |
| git -C 원본 ls-files -- '.env*' 'data/raw/*' | 0 | .env.example만 출력. 실제 비밀 파일/CSV는 checkout 대상이 아님 |
| git clone --local --no-hardlinks --no-checkout 원본 별도경로 | 0 | 독립 저장소 생성 |
| git -C 별도경로 checkout -b feedback-hub-integration 36186b58e965cff0bae0e8cbb6191433bcba2cc0 | 0 | 기준 커밋의 별도 브랜치 checkout |
| Invoke-WebRequest https://pypi.org/pypi/PyJWT/2.15.1/json | 1 | ConnectFailure/SocketException. 소켓 접근 거부, 목적지 151.101.192.223:443 |
| 웹 도구의 PyPI 파일 링크 조회 | 실패 | binary/octet-stream을 지원하지 않아 wheel 바이트를 받지 못함 |
| 사용자 다운로드 완료 응답 뒤 지정 파일 확인 | 1 | 지정 경로에 wheel 미존재. 기본 다운로드 폴더의 지정 파일도 찾지 못함. 다운로드 성공/해시 확인으로 처리하지 않음 |
| 별도 checkout 코드 편집 apply_patch | 도구 거부 | patch rejected: writing outside of the project; rejected by user approval settings |
| 편집 거부 후 대상 신규 파일 4개/pyproject 확인 | 0 | 새 지시서·backend/app/feedback.py·frontend/feedback-proxy.ts·frontend/src/FeedbackWidget.tsx 모두 미생성, PyJWT 선언 없음 |

도구 기준선 SHA-256은 027B6573CDC51FF71965A1B04495CE2DBEDFC7EEA74D343379DC5141351D3C1A다. 파일별 크기·SHA-256·설치 제품 버전은 [기준선](boiler-ops-tool-hashes.json)에 보존했다. 이는 기존 로컬 도구 관찰 기준이며 배포처 진위를 새로 인증했다는 의미가 아니다.

## 차단 사유와 재개 조건

사용자의 작업 승인은 받았지만 현재 편집 도구의 프로젝트 경계는 Feedback-Hub다. 디렉터리 생성/로컬 Git checkout은 실행됐으나 실제 코드 편집은 자동 승인 설정에서 거부됐다. 같은 수정을 다른 도구로 수행하거나 샌드박스/승인 설정을 낮추지 않았다. 위 별도 checkout을 실제 작업 공간으로 연 뒤 재개해야 한다. PyJWT·uv.lock 변경 승인은 유지되므로 다시 묻지 않는다.

지금은 추가 다운로드보다 작업 공간 전환이 먼저다. 패키지 확보가 가능해지면 고정 wheel을 프로젝트 안으로 복사한 후 아래 배포처 SHA-256을 재검증하고 설치한다. 캐시의 2.13.0/2.14.0 또는 수동 JWT 구현으로 대신하지 않았다.

- PyJWT 2.15.1 wheel: pyjwt-2.15.1-py3-none-any.whl
- 배포 URL: https://files.pythonhosted.org/packages/50/ca/44de4e75f8aadc457f0634be3b542815078ded46dca30efb960edeecad6e/pyjwt-2.15.1-py3-none-any.whl
- 배포처 SHA-256: 42d59d631f7768a1028a64c7ff581a9bf7519804daf91fc5b6c56e30eec5e193
- 기대값 출처: [PyPI 고정 버전 파일 정보](https://pypi.org/project/PyJWT/2.15.1/#files). 아직 로컬 바이트가 없어 크기·실제 SHA-256 검증/실행은 미완료다.

## 재개 시 구현·검증 범위

기존 세션을 사용한 5분 HS256 전용 토큰 발급, 로그인 뒤 동일 출처 SDK/SRI 마운트와 실제 view/tab 문맥 갱신, 기존 /api와 분리된 /feedback-api/v1 프록시, 해제 시 destroy를 구현해야 한다. 공개 프로젝트 키/앱 버전만 클라이언트에 넣고 비밀값은 서버에만 둔다.

로그아웃 후 호스트 경로의 기존 JWT 재사용 거부와 Hub의 기존 5분 JWT 계약을 구분해야 한다. 이 경계는 구현 전 실제 거부 테스트로 확인하고 기존 인증/DB 구조를 임의 변경하지 않는다. 기존 회귀 스크립트는 Kafka Compose 조작·실제 CSV/모델 사용을 포함하므로 현재 제약에서 그대로 실행하지 않았다. 실제 Kafka/WebSocket/AI/WebGL 회귀를 통과했다고 주장하지 않는다.

삭제 항목 없음. 배포·Push·전역 설정/인증 환경 값 변경·실제 비밀값 출력 없음. 기존 프로젝트의 가상 환경·node_modules·운영 파일도 수정하지 않았다.

최종 확인: Node 실행 파일 SHA-256 대조 후 node scripts/check-source-language.mjs 종료 코드 0(94개 파일·자체 검사 4개). 도구 기준선 5개 재검증 종료 코드 0. 원본 git status --short --untracked-files=no 및 별도 checkout git status --short는 모두 출력 없음·종료 코드 0이었다. 거부된 코드 수정이 적용되지 않았음을 확인했다. 기능 코드를 변경하지 못했으므로 Hub 전체 기능 검사를 다시 실행하지 않았고 BoilerOps 연동 통과로 표시하지 않는다.
