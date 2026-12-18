# 실제 Kafka·AI 회귀와 백업 복원 — 2026-11-24

실제 Kafka·AI 통합과 PostgreSQL·첨부의 격리 복원이 종료 0으로 통과했다. 2026-11-24 실행 결과를 2026-11-25 최종 정리했다. 기존 Hub/BoilerOps 성공 결과를 유지하며, 운영 배포·원본 컨테이너 중지·볼륨/기존 데이터 삭제·권한 설정 완화는 수행하지 않았다. 기술 스택·인증 방식·DB 스키마·의존성/lock은 변경하지 않았다.

## 실행 대상과 비밀값 경계

BoilerOps 대상은 사용자가 제공한 ZIP에서 분리한 .local/boiler-ops-archive/boiler-ops-agent 후보이며 원본 저장소를 덮어쓰지 않았다. 기존 FastAPI·CSV replay·Kafka consumer·WebSocket·AI 코드를 그대로 호출했다. 테스트 도구는 .local/boiler-ops-archive에 보관한다.

사용자는 기존 PostgreSQL 시작과 Kafka 시작·접속값 사용을 승인했다. 원본 .env 및 .env.security에서는 허용된 Kafka 항목만 메모리로 읽었고 새 검증 토픽에 한해 생성·송수신·토픽 ACL을 검사했다. 실제 비밀번호·JWT 서명 키·토큰·쿠키는 출력하지 않는다. 테스트용 앱 계정은 매 실행 시 별도로 생성하며 운영 자격 증명과 구분한다. 복원 테스트는 기존 로컬 관리자 자격 증명을 메모리에서만 사용했다.

## 실제 AI

[실행 결과](15-ai-regression.json)의 두 사례가 종료 0으로 통과했다. qwen2.5-coder:7b의 실제 Ollama HTTP 추론과 기존 FastAPI ASGI를 사용했으며 모델 응답을 모의 처리하지 않았다. 이 단독 검사는 해시가 맞는 공개 CSV 16행을 상태에 직접 적용하므로 Kafka 성공의 근거로 사용하지 않는다.

| 사례 | 결과 |
|---|---|
| 현재 관측값 질문 | 112.64초. 선택한 센서의 실제 수치와 답변 근거 일치, Trace 저장/조회 |
| 제어 질문 | 9.81초. 인과관계 미확인 및 허용 범위 없음 근거 확인, 읽기 전용 도구만 호출 |
| 인증/객체 권한 | 비인증 요청 401, 다른 사용자의 Trace 열람 거부 |
| 원본 상태 | 행 번호·센서 값 유지. 제어 상태를 수정하지 않음 |

처음에는 기존 모델 디렉터리에 대한 Ollama 하위 프로세스의 접근이 거부됐다. ACL을 바꾸지 않고 검증된 공개 모델 6개 파일만 .local/test-model-c3488dcb-923f-4daa-b5e9-c1dd21cb8416로 복사해 원본/복사본 SHA-256을 각각 대조했다. 개인 키나 사용자 설정은 복사하지 않았다. 약 4.68GB의 테스트 모델은 보존한다.

이후 테스트 환경에서 OS 프로필 변수를 제거해 기존 무결성 검사에서 RuntimeError가 발생했다. 테스트 환경에 OS 경로만 유지하도록 수정한 뒤 재실행했다. 제품 AI 구현을 변경하지 않았다. 최초 500과 진단은 [시도 기록](15-ai-asgi-attempt.json), [진단](15-ai-diagnostic-attempt.json)에 보존했다. 최종 로그는 [15-ai-runtime-attempt.log](15-ai-runtime-attempt.log)다.

## 실제 Kafka 통합

초기 60초 TCP 검사는 9092/19092 모두 연결 거부였다. [초기 결과](15-kafka-preflight.json)는 실패 이력으로 보존한다. 사용자가 Kafka를 다시 실행한 뒤 9092 접속과 실제 SASL 인증이 통과했다.

첫 실제 통합 실행은 CSV 16행·WebSocket·오류 이벤트 거부·복구·소비자 쓰기 차단까지 통과했으나 임시 Ollama 서버의 실행 시간이 끝나 AI 호출 503으로 종료 1이었다. [실패 결과](15-kafka-ai-unavailable-attempt.json)와 [로그](15-kafka-ai-unavailable-attempt.log)를 보존한다. 생성된 토픽 boiler.feedback-verify.5f289051b97c46beac7680a790de0f7d는 삭제하지 않았다. 검증용 Ollama만 해시 재검증 후 다시 시작했다.

재실행은 종료 0이며 [결과](15-kafka-regression.json)의 검사 6개가 모두 통과했다. [로그](15-kafka-regression.log)의 거부 이벤트 오류는 아래 의도한 잘못된 입력에 대한 차단 결과다.

| 검사 | 실제 결과 |
|---|---|
| 브로커·토픽·권한 | 실제 SASL 인증. 새 토픽 1개/파티션 1개 생성. 해당 토픽의 producer/consumer ACL 4개만 추가. 기존 토픽/클러스터 ACL 변경 없음 |
| CSV→Kafka→API→WebSocket | 실제 replay 16행의 모든 WebSocket 타임스탬프·태그·원문·숫자 값 일치. API 상태와 실제 consumer 연결 확인 |
| 쓰기 차단·거부 후 복구 | consumer의 Kafka 쓰기에서 TopicAuthorizationFailedError 확인. 중복/역순/미등록 태그 3건 거부 후 정상 17번째 이벤트로 복구 |
| Kafka→실제 모델 | AI 추론 121.86초. 실제 Kafka의 17번째 행 센서 값과 답변 근거 일치. Trace 소유자만 조회 가능, simulator 감사 기록 변경 없음 |
| API 재시작 | 검증용 API만 종료/재시작해 토픽 재수신과 17번째 값 복구, Trace/SQLite 보존, 이전 세션 401 확인 |
| 로그아웃 | 새 로그인 뒤 로그아웃 200, 해당 세션 재사용 401 |

성공 실행의 토픽 boiler.feedback-verify.c5c4d6a4c7684c19865c5c79099f6f6f도 삭제하지 않았다. 두 검증 토픽은 각각 보관 한도 24시간/64MB, 메시지 한도 64KiB로 생성했다. 기존 브로커/컨테이너를 재시작하는 장애 시험, 이미지 다이제스트 확인, 브라우저 렌더링 검사는 이번 실행에 포함하지 않았다. 기존 브라우저 성공 기록은 [14번 결과](14-reverification.md)에 유지한다. 실제 AI 지연이 길어 성능 목표 통과로 간주하지 않는다.

## PostgreSQL·첨부 복원

[실제 복원 결과](15-backup-restore.json)와 [로그](15-backup-restore.log)의 종료 코드는 0이다. 서버·클라이언트는 PostgreSQL 17.12다. 원본은 읽기 전용 REPEATABLE READ 트랜잭션에서 스냅샷을 내보내 pg_dump에 전달했고, 원본에 테스트 자료를 쓰지 않았다.

1. 원본 DB를 새 DB feedback_restore_d939ff766965_1로 복원했다. 16개 테이블의 데이터·제약/인덱스 포함 스키마를 비교해 일치를 확인했다. 원본 참조 첨부는 0개였다.
2. 첫 복원 DB에만 테스트 피드백·이미지를 생성한 뒤 그 DB와 비공개 첨부를 백업했다. 새 DB feedback_restore_d939ff766965_2와 별도 저장 경로에 복원해 16개 테이블·이미지 SHA-256을 비교했다.
3. 복원한 실제 관리자 계정으로 API 로그인·me 200·첨부 200·비인증 첨부 401·로그아웃 200·이전 세션 401을 확인했다. 두 복원 DB에서 인증 검사가 통과했다.

pg_dump/pg_restore는 두 차례 모두 종료 0이었다. --no-owner/--no-acl을 사용했으므로 역할/ACL 복원 성공은 주장하지 않는다. 두 테스트 DB와 .local/backup-verify-d939ff766965의 비공개 백업·첨부는 삭제하지 않았다. 실제 데이터가 있는 백업 파일은 공개 결과물에 넣지 않는다. 정기/외부 백업·암호화·보존 주기·운영 복구 시간·배포 롤백은 미검증이다.

첫 사전 검사는 원본 PostgreSQL 연결 거부로 종료 1이었고 생성된 DB가 없었다. 초기 기록에 계획한 DB 이름을 보존 대상으로 표시한 테스트 도구의 오류를 수정해 [정정 결과](15-backup-preflight-clarified.json)에 구분했다. 사용자가 기존 컨테이너를 시작한 뒤 실제 복원에 성공했다.

## 실제 명령과 종료 상태

명령은 프로젝트 루트 기준이다. 각 실행 전 Node/설치된 의존성 또는 Python 런타임의 고정 해시를 검사했다. .local 도구는 별도 설치 없이 기존 라이브러리·공식 클라이언트를 사용한다.

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| node .local/boiler-ops-archive/verify-runtime.mjs | 0 | Python 런타임/의존성 14,428개 해시 확인 |
| node .local/boiler-ops-archive/verify-browser.mjs --node-only | 0 | 브라우저를 실행하지 않는 검사에 필요한 6,392개 확인. 미사용 DockSlate 3개 제외 |
| ollama.exe --version | 0 | 0.40.8. MLX 관련 stderr 경고 관찰. 버전 확인을 추론 성공으로 계산하지 않음 |
| wsl.exe --list --quiet | -1 | Wsl/E_ACCESSDENIED. WSL/컨테이너 직접 조회 불가 |
| python -u -X utf8 .local/boiler-ops-archive/check-real-ai.py | 첫 시도 1, 수정 후 0 | 실제 모델 질문 두 사례·Trace·권한 검사 |
| python -u -X utf8 .local/boiler-ops-archive/extract-pg-tools.py | 0 | 배포처 SHA-256 대조 후 클라이언트/DLL 31개만 추출 |
| node .local/boiler-ops-archive/backup-restore.mjs | 사전 검사 1, 재실행 0 | 기존 컨테이너 시작 후 DB/첨부 두 번 복원·비교·API 인증 |
| pg_dump --version / pg_dump / pg_restore | 각각 0 | 버전 확인 1회, 덤프/복원 각 2회. 접속 비밀번호는 프로세스 환경에만 전달 |
| python -u -X utf8 .local/boiler-ops-archive/check-real-kafka.py | 첫 시도 1, 재실행 0 | 실제 Kafka·HTTP·WebSocket·모델·API 재시작, 검사 6개 통과 |

## 외부 리소스 무결성

기존 설치에서 처음 기록한 해시는 배포처 진위 증명과 구분한다. 사용 직전 고정 manifest와 파일을 다시 검증했고 기대값을 덮어쓰지 않았다.

| 리소스·출처 | 버전·크기·SHA-256 |
|---|---|
| [EDB Windows 바이너리](https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip), [배포처 체크섬](https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip.sha256) | 17.12-1, postgresql-17.12-1-windows-x64-binaries.zip, 386,263,884 bytes. a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c |
| 추출한 클라이언트/DLL 31개 | [개별 해시](15-pg-client-hashes.json). manifest SHA-256 b5d113b27787dedf0e96006952595b3d246e639f26df7b64cebfb6f2917c742c. 원본 ZIP 체크섬에서 유도 |
| 기존 설치 [Ollama](https://github.com/ollama/ollama/releases/tag/v0.40.8) | ollama.exe, 28,141,960 bytes. 034a26a71836df581ef8b9ab4db489154f548c81b53aa8816d0e843b9e385c2b. Authenticode Valid/Ollama Inc. |
| Ollama 라이브러리·모델 | [개별 크기/해시](15-ai-resource-hashes.json), manifest SHA-256 4ab69095f50b7b6d9733e53988325d517402d5b5f626f478a6567cb097eb6020. 설치 파일 988개 3,495,908,252 bytes, 모델 6개 4,683,088,419 bytes. 라이브러리의 배포처 체크섬 독립 대조는 미실행 |
| [qwen2.5-coder:7b manifest](https://registry.ollama.ai/v2/library/qwen2.5-coder/manifests/7b) | 로컬 manifest SHA-256 dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364. 모든 모델 레이어의 manifest 크기/해시와 복사본 재검증 |
| 공개 CSV | 기존 infra/resource-integrity.json 고정 버전의 dataset. SHA-256 fb995b76ab26e11f2c66226c9b2aa54388e0c04e41d6ce3a8106cef804cd2419, 실제 replay가 참조 직전 확인 |

[다운로드 메타데이터](15-postgres-resource.json), [서명·실행 파일 기록](15-runtime-tool-hashes.json), [모델 복사 검증](15-test-model-copy.json)에 파일별 근거를 보존한다. 모델 레이어의 로컬 manifest 일치는 공급망 전체 신뢰 보장을 뜻하지 않는다.

기존 DockSlate CLI의 기대 해시 불일치는 여전히 미해결이며 실행하지 않았다. Chrome 자동 갱신으로 기존 해시 목록의 구성 파일 한 개가 사라져 전체 브라우저 리소스 검사는 실패 상태다. 이 두 문제를 새 기준선으로 덮어쓰지 않았다. 전체 npm test의 과거 실패를 이번 개별 검사 성공으로 바꾸지 않는다. 당시 DB의 superuser 접속 문제는 이후 [17번 작업](17-database-runtime-role.md)에서 해결했으며 운영 준비 상태는 [출시 점검](13-release-readiness.md)에 구분한다.
