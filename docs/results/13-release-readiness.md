# 출시 전 보안·운영 점검 — 2026-11-23

현재는 로컬 개발·웹 서비스 연동 검증 단계다. 요청량·저장량·댓글 중복 방지는 [운영 안정성 검증](18-operational-stability.md), DB 권한은 [분리 검증](17-database-runtime-role.md)을 마쳤다. [백업](19-scheduled-backups.md)은 로컬 검증 완료로 현 단계 작업을 종료했다. 사용자 지시에 따라 외부 경로 요청을 중단하고 외부 보관·예약·보존에 따른 삭제를 실제 운영 배포 준비 단계로 보류한다. 실제 브라우저 연동은 [20번 결과](20-integration-check.md), 현재 원본 적용 준비·전체 테스트 실패 분리는 [21번 결과](21-original-integration-ready.md)를 따른다. 15개 파일 패치의 격리 적용·인증·타입·빌드는 통과했으며 원본은 수정하지 않았다. 전체 npm test는 PowerShell 실행 정책·DockSlate/Chrome 리소스·운영 테스트 DB 사전 조건 때문에 미통과다. 실제 배포·롤백은 별도 미완료 항목이다.

이후 사용자 요청의 [실제 재검증](14-reverification.md)에서도 DB 권한 검사는 실패였다. 개별 기능/브라우저는 통과했으나 전체 npm test는 DockSlate 해시 불일치로 실패했고, 전달 패치 적용 오류는 v2로 수정했다. 아래 과거 성공 기록을 현재 전체 검증 성공으로 사용하지 않는다.

| 사용자 점검 항목 | 판정 | 실제 근거와 남은 일 |
|---|---|---|
| API 키 노출 | 검사 범위 통과 | 실제 서버 환경의 비밀값 및 인코딩 변형이 클라이언트 빌드 17개 파일에서 발견되지 않았다. 값을 출력하지 않았다. 다른 배포본·과거 자산은 미검증 |
| GitHub 비밀 정보 | 부분 확인 | 로컬 BoilerOps Git 전체 참조 47개 커밋의 Gitleaks 결과 0건. Hub에는 .git이 없고 원격 GitHub 전체 이력을 확인하지 않았다. 파일 검사에서 접근 거부 27개가 생겨 전체 무유출로 단정할 수 없음 |
| 인증 작동 | 로컬 통과 | 기존 Hub 77 tests 성공 기록 유지. 신규 실제 PyJWT 검사·Host 로그인·Admin 로그인·비인증 401·로그아웃 후 기존 JWT의 호스트 프록시 401 확인 |
| DB 권한 | 수정 후 로컬 통과 | [17번 검증](17-database-runtime-role.md)에서 API를 제한 계정으로 전환. superuser·CREATEDB·CREATEROLE·REPLICATION·BYPASSRLS·public CREATE·소유권·특권 상속 모두 없음. 실제 API/브라우저 통과, 관리자 접속 주입 시 서버 시작 거부. 관리 명령의 기존 권한은 별도 유지 |
| API 악용 방지 | 수정 후 로컬 통과 | [18번 검증](18-operational-stability.md): IP 300회/60초, 프로젝트·사용자 120회/60초, 프로젝트 파일·피드백/댓글 본문 2 GiB. 별도 테스트값으로 헤더/세션/JWT 교체 우회·동시 저장·격리·댓글 재시도 중복 방지 통과. 단일 프로세스의 시간창·재시작 초기화, 물리 디스크/여러 프로세스 전체 한도는 별도 위험 |
| AI 지출 | 제한 확인 | BoilerOps는 로컬 Ollama 연결이며 생성 길이·문맥·동시 실행·시간 제한이 있다. 유료 AI API 결제 연결은 발견하지 않았다. 인프라 비용·총예산·비용 알림은 보장/검증하지 않음 |
| 입력값 검증 | 로컬 통과 | Hub 기존 API·파일·프로젝트 권한 검사, BoilerOps 기존 보안 70개 및 새 JWT의 서명/만료/프로젝트/세션 검사 통과 |
| 오류의 민감정보 | 검사 범위 통과 | 기존 오류/로그 회귀 및 클라이언트 환경 분리 검사 통과. 신규 401/503에 실제 비밀번호·키·토큰 출력 없음. 운영 프록시/APM 로그는 미검증 |
| 백업 | 현 단계 로컬 검증 완료·운영 전환 보류 | [19번 검증](19-scheduled-backups.md): 16개 테이블·PNG/DOM/HTML 백업·격리 복원·동시 쓰기 시점·실패 감지 통과. 외부 경로 공백·예약/자동 삭제 비활성 유지. 사용자 지시로 경로 요청을 중단하고 외부 백업·예약·보존은 운영 준비 시 검토. 기존 DB·첨부·백업 보존 |
| 결제 | 해당 없음 | 현재 계약과 구현에 결제 기능 없음. 결제 처리가 정상이라고 표시하지 않음 |
| 이메일 도착 | 해당 없음 | Hub 알림은 REST/DB 기능이며 이메일 발송 기능 없음. 받은편지함 도달 검사 미실행 |
| 모바일 | 수정 후 로컬 통과 | 신규 패널의 320px 화면 잘림과 AI 버튼 위치를 수정했다. 실제 브라우저에서 패널 x=12, 오른쪽=292.8, 상단=26, 하단=586; layout/scroll=305로 넘침 없음. 다른 기기 전체를 보장하지 않음 |
| 페이지 속도 | 부분 확인 | 프로덕션 빌드 성공. 주요 JS 246.71kB(gzip 78.47kB), 3D 청크 별도 분리, 폰트 2,057.69kB. 개발 브라우저 로드 약 1.95초는 참고 측정이며 운영 성능/SLO 통과 기준으로 사용하지 않음 |
| SEO | 부분 확인 | BoilerOps 정적 문서 44개 색인 대상·내부 링크 511개의 오프라인 검사 통과. 실제 배포 색인·검색 콘솔·운영 canonical 설정은 미검증. 인증 뒤 업무 화면과 구분 |
| 분석 도구 | 미구현 | 별도 방문 분석 서비스 설정을 발견하지 않았다. 설치·전송 동의·외부 서비스 연결은 실행하지 않음 |
| 개인정보 처리방침 | 미확인 | 공개 개인정보 처리방침 문서를 찾지 못했다. 실제 운영자·수집/보관/삭제 정책 확정이 필요하며 내용을 임의 작성하지 않음 |
| 사용자 연락 경로 | 부분 확인 | 로그인 뒤 피드백 접수는 실제 통과. 로그인할 수 없는 사용자의 공개 연락처/문의 양식은 확인되지 않음 |
| 롤백 계획 | 문서화·로컬 복원 통과 | [롤백 절차](../security/rollback-plan.md)와 해시 고정 원본 ZIP이 있다. 격리 DB/첨부 복원은 통과했으며 실제 배포 교체·이전 버전 복귀는 미검증 |

## 실행 기록

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| node .local/boiler-ops-archive/check-release.mjs | 1 | 클라이언트 비밀값 일치 0개. DB 권한 검사 실패로 실패 종료. [원시 결과](13-release-readiness.json) |
| gitleaks dir apps / packages / scripts / docs --config 전용설정 --gitleaks-ignore-path 빈파일 --ignore-gitleaks-allow --redact=100 --report-format json | 각각 0 | 탐지 0건. 접근 거부로 apps 21개·packages 4개·scripts 2개를 읽지 못해 검사 불완전 |
| gitleaks git 원본BoilerOps --log-opts=--all --config 전용설정 --gitleaks-ignore-path 빈파일 --ignore-gitleaks-allow --redact=100 --report-format json | 0 | 로컬 전체 참조 이력 탐지 0건. 원격 조회를 대신하지 않음 |
| git -C 원본BoilerOps rev-list --all --count | 0 | 47개 커밋 |
| gitleaks dir 전달용BoilerOps소스 --config 전용설정 --gitleaks-ignore-path 빈파일 --ignore-gitleaks-allow --redact=100 --report-format json | 0 | 탐지 0건. 접근 거부 51개(주로 문서 미리보기)가 발생해 전체 탐지 완료로 표시하지 않음 |
| node .local/boiler-ops-archive/check-release.mjs --client-only | 0 | 모바일 수정 후 최종 클라이언트 빌드 17개에 현재 서버 비밀값 일치 0개. [결과](13-final-client-secrets.json) |
| node .local/boiler-ops-archive/check-delivery.mjs | 0 | 전달 파일 242개 해시, 텍스트 205개의 현재 서버 비밀값 일치 0개 확인. [범위와 타사 문자열 관찰](12-delivery-source-check.json) |
| node --import tsx --test .local/boiler-ops-archive/live-check.ts | 0 | 실제 HTTP·PyJWT·PostgreSQL·브라우저 연동. [실행 로그](12-live-validation.log), [브라우저 결과](12-browser-integration.json) |
| .local/boiler-ops-archive/check-handoff.ps1 | 0 | 실제 브라우저 다운로드 ZIP의 응답 SHA-256·공개 댓글 2개·자산 3개 크기/해시·내부 메모 제외 확인 |

Gitleaks v8.30.1 실행 전 크기 22,575,104 bytes 및 SHA-256 17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c를 확인했다. 출처와 도구 해시는 [기록](release-audit-tool-hashes.json)에 있다. 탐지 보고서는 13-gitleaks-*.json이며 실제 비밀값을 출력하지 않도록 redaction을 사용했다.

DockSlate docker.exe는 기존 기대 SHA-256과 달라 실행을 중단했다. [변경 관찰값](12-dockslate-integrity-change.json)을 별도로 보존했고 기대값을 바꾸지 않았다. DB TCP/SQL 접속 성공은 Engine/Compose CLI 검증 성공을 의미하지 않는다.

삭제 항목 없음. 권한 역할·인증 환경 변수·운영 데이터·의존성 추가 승인의 범위를 확대하지 않았다.

이 문서 작성 당시 TCP 확인은 PostgreSQL 55432 성공, 기본 Kafka 9092/대체 19092·Ollama 11434 연결 불가였다. 이후 사용자가 기존 Kafka를 시작하고 접속값 사용을 승인한 뒤 [실제 Kafka·AI 회귀와 로컬 복원](15-kafka-ai-backup.md)이 통과했다. AI 실행은 로컬 모델을 사용했고 외부 유료 모델 호출은 없었다. 컨테이너/볼륨 조작·원본 모델 변경 없이 검증용 모델 복사본과 임시 API/Ollama를 사용했다.
