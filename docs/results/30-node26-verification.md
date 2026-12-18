# Node 26과 PostgreSQL 18 로컬 검증

2026-12-19 기준. [실행 환경 결정](../decisions/0005-node-26-runtime.md)에 따라 Hub는 26.15.1 이상 27 미만을 사용한다. 현재 검증 대상은 Windows x64 26.15.1이다. [Node.js 보안 공지](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability)에서 CVE-2026-143945 수정 버전을 확인했다.

## 배포 파일 대조

공식 [26.15.1 해시](https://nodejs.org/dist/v26.15.1/SHASUMS256.txt)와 [24.24.0 해시](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt)를 대조했다. SHA-256과 실행 파일 Authenticode 서명 확인은 종료 0이다. 설치 과정에서 NVM의 별도 설치와 겹쳐 첫 복사가 종료 1로 중단됐다. 최종 NVM 목록에는 26.15.1만 있다. 24 실행 기록은 최종 검증에서 제외했다. 두 배포 ZIP과 임시 압축 해제 폴더는 정리했다.

| 파일 | 바이트 | SHA-256 |
|---|---:|---|
| [node-v26.15.1-win-x64.zip](https://nodejs.org/dist/v26.15.1/node-v26.15.1-win-x64.zip) | 41382715 | d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e |
| [26.15.1 node.exe](https://nodejs.org/dist/v26.15.1/win-x64/node.exe) | 100523336 | b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e |
| [node-v24.24.0-win-x64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) | 37858374 | 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc |
| [24.24.0 node.exe](https://nodejs.org/dist/v24.24.0/win-x64/node.exe) | 91081032 | 48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e |

기존 [NVM Windows](https://github.com/coreybutler/nvm-windows/releases/tag/1.2.2) nvm.exe 7071344바이트, 서명 유효, SHA-256 665b0b033e88098367381e929b71cfc96dc4058a3cb6fef760a0ccc9a883dd13. 의존성 설치나 잠금 파일 변경은 없었다.

도구 검증은 02번의 패키지 목록과 Compose 해시, 29번의 Docker CLI 해시, 실제 Node 실행 파일을 사용한다. 서명 없는 DockSlate 0.1.33 래퍼는 기존 값과 불일치하여 실행하지 않았다. 설치 스크립트도 검증한 libexec 경로를 직접 사용한다. 설치 스크립트의 실제 의존성 설치와 컨테이너 재구성은 수행하지 않았다.

Chrome 159.0.8154.59에서 159.0.8154.110으로 업데이트 대기 중이었다. [최초 목록](30-browser-resource-hashes.json)의 XML과 비교해 아이콘 버전 경로만 변경됨을 역산해 확인했다. 두 버전 실행 파일과 핵심 DLL의 Google LLC 서명을 확인했다. 설치 통계 파일은 실행 리소스에 포함하지 않았다. [대기 중 목록](30-browser-pending.json)은 539개, [전환 후 목록](30-browser-active.json)은 273개다. 후자는 새 실행 파일이 정식 파일명으로 교체될 때의 예상 목록이며 전환 후 실행은 미검증이다.

## 검증 환경

전용 DB `feedback_restore_07d3138a218f4190_2`는 기존 18 복원본 `feedback_backup_restore_07d3138a218f4190`을 TEMPLATE으로 한 번 복제했다. 001~005 적용을 확인했다. 17의 데이터 볼륨과 덤프는 유지했다.

재현 시 API와 관리 URL의 호스트가 모두 127.0.0.1:55433인지 확인한다. 두 URL의 DB명만 현재 프로세스에서 전용 DB로 변경한다. `OPERATIONAL_TEST_DATABASE`와 `DB_PERMISSION_TEST_DATABASE`에 같은 이름을 설정한다. [역할 SQL](../security/database-role-review.sql)의 CONNECT·USAGE·테이블 GRANT와 [005](../../apps/api/sql/005_project_integration.sql) 마지막 블록의 권한만 전용 DB에 적용한다. 역할 생성과 원본 DB 변경은 금지한다. 검증 후 전용 DB에서 임시 권한을 회수한다.

Admin 빌드가 있는 상태에서 별도 터미널로 `node node_modules/vite/bin/vite.js preview apps/admin --host 127.0.0.1 --port 5174 --strictPort`를 실행한다. 완료 후 이 프로세스만 종료한다.

## 실행 이력

- `node -v`, `node scripts/workflow.mjs context` 종료 0. v26.15.1 확인.
- `node scripts/workflow.mjs verify` 첫 실행 종료 1. Chrome XML 변경으로 2단계 통과, 1단계 실패, 31단계 미실행. `diagnose --verify` 종료 1.
- 두 번째 실행 종료 1. 도구·패키지 6393개와 Chrome 539개 일치. 29단계 통과 후 test:operational 실패, 4단계 미실행. 이전 작업 폴더의 PNG 절대 경로가 사라졌다. 원래 [15번 기록](15-pg-client-hashes.json)과 같은 backup-fixture.png 142291바이트를 tests/fixtures에 복사했다. SHA-256 83908015706175d8f3ce9ca43e9dabdb3cca7b42b8c2929e2d95f79c4d556227. 운영·권한 테스트는 이 상대 경로와 기존 해시를 사용하며 결과는 각 실행의 독립 폴더에 저장한다.
- 재실행 도우미의 특수 기호가 PowerShell 입력 인코딩으로 바뀌어 구문 오류로 종료 1. 이때 검증은 시작되지 않았다. 기호 의존성을 제거했다.

## 최종 결과

Node v26.15.1에서 `node scripts/workflow.mjs verify` 종료 0. 전체 34단계 성공, 실패·미실행 0. 별도 `node node_modules/tsx/dist/cli.mjs --test tests/database-permissions.test.ts` 5건 통과, 건너뜀 0, 종료 0. `node scripts/workflow.mjs report --verify`와 `node scripts/workflow.mjs clean:temp` 종료 0. Node 24 검증은 중단되어 전체 결과가 없으며 이 수치에 포함하지 않았다.

- 전체 결과는 `.local/workflow/verify-2026-12-18T15-46-58.991Z-acf3e8e1-d134-4015-9097-0131b97aea17.json`과 `.local/workflow/report-79490334-c0e5-42db-b126-9d3d14e6fdf0.md`에 있다. 파일명은 UTC 기준이다.
- 운영 안정성 10개 확인 항목은 `.local/operational-storage-a542f2b2-14b2-420f-8ff8-1179205f3c88/result.json`, 별도 DB 권한은 `.local/permission-storage-50ea4903-f375-49c1-b2c5-ef121de55e7f/result.json`에 있다.
- 전용 DB의 런타임 그룹에 부여한 테이블·함수·스키마·CONNECT 권한을 회수했다. 종료 0, public 열 권한 0건. DB에 연결된 테스트 자료와 증거 두 폴더를 유지했다. 검증용 임시 폴더 24개는 삭제했다. 다음 실행 시 전용 DB의 권한 준비가 필요하다.
- 실행 설정은 .nvmrc, package.json, scripts/setup.ps1, scripts/workflow.mjs, scripts/workflow-hub.mjs에 반영했다. 테스트 변경은 tests/operational.test.ts, tests/database-permissions.test.ts, tests/fixtures/backup-fixture.png다. 문서는 .project/plan.md, AGENTS.md, README.md, CHATGPT_HANDOFF.md, 결과 01·29·30번과 Chrome 목록 세 개다.
- 설치된 NVM 실행 파일과 Hub에서 시작한 프로세스만 확인했다. 다른 프로젝트를 재시작하거나 운영 배포·롤백, 외부 연동 재검증을 수행하지 않았다.
