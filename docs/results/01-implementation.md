# 구현·검증 결과

> **작업 1~10 Hub 단독 실행 검증 완료. BoilerOps 실제 연동/회귀는 별도 미실행.**
> 기존 인증 성공(2026-11-21): 사용자 비밀번호 수정 후 관리자 생성 및 실제 브라우저 인증 성공. 환경 검사 6개·인증 검사 13개·클라이언트 환경 분리 검사 1개 통과. esbuild의 앞선 간헐 읽기 오류는 현재 재현되지 않지만 내부 원인은 미확정이며 해결 완료로 단정하지 않음. 최신 Hub 전체 검증은 2026-11-22 작업 10 결과를 따른다.
> 추가 검증 완료: 기존 성공 결과를 유지한다. [추가 인증 검증](02-auth-verification.md), [피드백 CRUD](03-feedback-crud.md), [공통 Widget](04-widget.md)에서 실제 API/브라우저·전체 빌드·타입·비밀값 대조 통과를 확인했다. Widget은 2026-11-22 React/HTML 동일 번들 사용과 정리 계약 검증까지 완료했다.
> 작업 5도 [화면 수집·파일 검증](05-capture-and-files.md)의 실제 API/브라우저·기존 인증/CRUD 회귀 총 37개·전체 빌드·타입·비밀값 대조를 통과했다. DOM 기반 이미지는 부분 수집이며 원본과의 차이·누락 한계를 유지한다.
> 작업 6은 [댓글·멘션 검증](06-comments-and-mentions.md)의 공개/내부 권한·명시적 ID 멘션·Admin/Widget 실제 대화·빌드·타입·비밀값 대조까지 통과했다. 기존 성공 기록은 유지한다.
> 작업 7은 [알림 검증](07-notifications.md)의 실제 API·Admin/Widget·권한/파일 회귀 38개와 빌드·타입·비밀값 대조를 통과했다. 중지됐던 Hub DB는 사용자가 다시 시작했고 TCP/API health 200과 검증 복구를 확인했다. Docker CLI 접근 거부 125는 해결 완료로 처리하지 않는다.
> 작업 8은 [상태·재요청 검증](08-workflow.md)의 API·브라우저·CRUD/알림 회귀 26개와 빌드·비밀값 대조를 통과했다. 연속 상태 변경 중 상세 재조회가 편집 값을 덮어쓰는 문제를 수정하고 다시 확인했다.
> 작업 9는 [ZIP·수동 증빙 검증](09-handoff-and-evidence.md)의 실제 ZIP 해제/해시·권한·Admin 전후 이미지/수동 기록·파일/댓글 회귀 30개와 전체 빌드·타입·실제 비밀값 대조를 통과했다. CSP 비교 테스트 오류와 320px 배치 실패를 보존하고 수정 후 재검증했다.
> 작업 10은 [전체 E2E·최종 검증](10-e2e.md)의 실제 빌드 기반 전체 업무 흐름과 npm test(77 tests/77 pass/0 fail/0 skipped, 해시 검증기 자체 검사 3개)를 통과했다. 빌드·타입·환경·권한·파일/ZIP 해시·실제 비밀값 대조·구조 검사 모두 종료 코드 0이다. 실패 이력과 [실행 로그](10-validation.log)를 보존했다.

## 설계·구조 정합성 검토

`AGENTS.md` → `.project/plan.md` → `DESIGN.md` → `docs/architecture/*` → `docs/contracts/*`를 읽은 뒤 `CODEX_TASK.md`, `docs/instructions/01-implementation.md`, BoilerOps·DockSlate 연동 경계를 확인했다.

| 항목 | 확인 결과 |
|---|---|
| 저장소 구성 | API·Admin·Widget·공통 계약의 npm Workspaces 구조가 설계와 일치. `apps/demo` 없음 |
| 기술 스택 | Node 24·TypeScript·Express 5·React/Vite·pg·PostgreSQL 17·rrweb-snapshot 선언이 설계와 일치. 설치·실행은 별도 미검증 |
| 인증·DB | SQL 001~003에 provider/subject 신원, 로컬 자격 증명, DB 세션, 프로젝트 멤버십, 단일 담당자 FK, version, 접수 멱등키가 존재. 실제 API 연결 없음 |
| API·화면 | API는 health/501 응답, Admin과 Widget은 미구현 안내 골격. README의 미구현 표시가 실제 코드와 일치 |
| 구성원 관리 | 기획·권한 설계에는 구성원 등록/관리가 있으나 API 계약에는 구성원 GET만 정의됨. 후속 구현 시 쓰기 계약 구체화 필요. 임의 엔드포인트 추가 안 함 |
| 업로드 계약 | 접수→파일 업로드 순서는 정의되어 있으나 assets/snapshots의 전송 본문 규격은 구체화되지 않음. 작업 5에서 SDK/API 계약을 함께 확정해야 함 |
| Git | 현재 디렉터리에 `.git`이 없음. Git 변경 비교·브랜치 확인 불가. 저장소 초기화·복제·커밋 안 함 |

## 작업 1 변경

| 파일 | 변경 내용 |
|---|---|
| `apps/api/src/config.ts` | DB URL 필수 검사, 루프백 바인딩, 포트·허용 Origin 유효성 검사. 오류에 접속 비밀값 미포함 |
| `apps/api/src/index.ts` | 서버 시작 전 공통 환경 검증 적용 |
| `apps/api/scripts/migrate.ts` | DB URL 누락 시 pg 기본 연결 방지. 연결 실패 시에도 pool 종료. 기존 마이그레이션 순서·기록·트랜잭션 유지 |
| `packages/widget/package.json` | Vite 번들 생성 전 TypeScript 검사 추가 |
| `scripts/setup.ps1` | Windows PowerShell의 한글 파싱 오류를 UTF-8 BOM으로 수정. Node 24·Docker Context/엔진/Compose 확인 후 설치·설정 진행. lock 생성 없이 기존 의존성 설치, 빌드 실패 시 중단, DB health 대기 후 마이그레이션 |
| `tests/environment.test.mjs` | DB 설정 누락·오류 메시지·기본값·외부 바인딩·포트·Origin 경계 검사 5개 |
| `tests/setup.test.mjs` | Windows PowerShell 실행 및 Docker 진단 실패 시 `.env`/lock 생성 전 중단 검사 1개. Docker 실패만 스텁 처리한 스크립트 회귀 검사이며 실제 엔진 검증 아님 |
| `package.json` | `test:environment` 명령 추가. 기존 기능 테스트 미구현 실패 명령 유지 |
| `README.md` | 환경 검사 실행법과 현재 제약 기록. 주요 기능 미구현 표시 유지 |
| `docs/results/01-implementation.md` | 정합성 검토·실행 결과·미완료 항목 기록 |

제품 코드·문서 삭제 없음. 기존 SQL 001~003, 기술 스택, 인증·DB 구조, 의존성 선언 버전 변경 없음. `.env`·lock 파일 생성 없음. BoilerOps·DockSlate 소스 및 기존 컨테이너·볼륨 변경 없음.

## 최초 실행 기록

실행 환경: Windows PowerShell, Node `v24.22.1`, npm `11.17.0`. 작업 디렉터리는 Feedback-Hub이며 Downloads가 아니다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `node --version` | 0 | `v24.22.1` |
| `npm --version` | 0 | `11.17.0` |
| `git status --short` | 1 | `fatal: not a git repository`. 변경 diff·브랜치 확인 불가 |
| `npm run verify` | 0 | 필수 파일 27개 구조 확인. 기능 테스트 아님 |
| `npm run test:environment` | 0 | 최종 6 tests, 6 pass, 0 fail, 0 skipped |
| PowerShell `Parser.ParseFile` 검사 | 0 | BOM 수정 후 `setup.ps1 syntax OK` |
| `npm install --package-lock=false --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=5000` | 1 | npm 레지스트리 `@playwright/test` 요청이 `EACCES`로 실패. 기존 선언 의존성 설치 실패. 패키지 버전 유효성도 확인하지 못함 |
| `npm run build` | 1 | contracts 단계에서 `tsc` 미설치로 실패. Widget/API/Admin 빌드까지 도달하지 못함 |
| `npm run db:migrate` | 1 | `tsx` 미설치로 실패. PostgreSQL 연결·SQL 적용 전 중단 |
| `npm test` | 1 | 기존 `기능 테스트 미구현` 실패 안내 확인. 환경 검사로 기능 테스트를 대체하지 않음 |
| `& .\scripts\setup.ps1` (수정 후) | 1 | Node 검사 후 `docker context show`에서 `DockSlate CLI: 액세스가 거부되었습니다. (os error 5)`. `.env` 생성·설치·Compose 실행 전 중단 |

최초 `npm install --package-lock=false --ignore-scripts --no-audit --no-fund` 실행은 응답 대기 후 중단(종료 코드 1)했고, 재시도·대기 시간을 제한한 위 명령으로 설치 실패를 확인했다. `ignore-scripts` 진단 시도는 정상 설치 완료나 네이티브 Argon2 검증을 의미하지 않는다.

수정 전 설정 스크립트 실행과 PowerShell 구문 검사는 한글 문자열 파싱 오류로 실패(각 종료 코드 1)했다. UTF-8 BOM 추가 후 구문 검사와 스크립트 회귀 검사가 통과했고, 실제 실행은 Docker Context 접근 거부까지 진행했다.

`node --check apps/api/src/config.ts`는 TypeScript 구문을 처리하지 못해 종료 코드 1이었다. 이후 Node의 `stripTypeScriptTypes`와 `vm.SourceTextModule`을 사용해 `config.ts`, `index.ts`, `migrate.ts`의 타입 제거 후 모듈 구문만 검사했고 종료 코드 0, 각 파일 `syntax OK`를 확인했다. 실험 기능 경고가 출력되었으며 **TypeScript 타입 검사·모듈 연결·실제 실행 검증이 아니다**. 실행 명령:

```powershell
node --experimental-vm-modules -e "const fs=require('node:fs'); const {stripTypeScriptTypes}=require('node:module'); const {SourceTextModule}=require('node:vm'); for(const file of ['apps/api/src/config.ts','apps/api/src/index.ts','apps/api/scripts/migrate.ts']) { new SourceTextModule(stripTypeScriptTypes(fs.readFileSync(file,'utf8'))); console.log('syntax OK:',file); }"
```

Docker의 `context show`, `info --format '{{.ServerVersion}}'`, `compose version` 직접 진단도 모두 접근 거부를 출력했다. 엔진·Context 실체를 확인하지 못했으므로 Compose 조작·Context 전환·대체 엔진 사용 안 함. `.env`, `package-lock.json`, `node_modules`의 부재를 마지막 파일 존재 검사로 확인했다.

## 환경 오류 재진단·복구 시도 — 2026-11-20

### npm 오류 경로와 원인 구분

- 실제 명령 실행 계정은 `whoami /user`에서 `desktop-gkpc8p9\codexsandboxoffline`로 확인했다. `CodexSandboxUsers`, 일반 `Users` 그룹이며 관리자 계정으로 실행하지 않았다. `USERPROFILE`과 `LOCALAPPDATA`는 기존 `C:\Users\user` 경로를 가리킨다.
- 기존 npm 캐시는 `C:\Users\user\AppData\Local\npm-cache`. 최초 실행에는 이 경로의 `_logs` 쓰기 실패와 레지스트리 FetchError가 함께 출력되어 있었다. 캐시와 `_logs`의 표시된 ACL에는 `CodexSandboxUsers` Modify 및 `user` FullControl이 있었다. **표시된 DACL만으로 일반 Windows 사용자 권한 손상이라고 판단할 근거는 없다.** 제한된 실행 토큰과 세션의 쓰기 허용 경로도 함께 적용된다.
- 명령에 `--cache .local/npm-cache`를 지정한 결과 `.local/npm-cache/_logs`에 npm 로그가 정상 생성됐다. 전역 npm 설정·기존 캐시 권한·기존 캐시 데이터는 변경하지 않았다. **이 조치로 확인된 복구 범위는 로그 저장뿐이다.**
- 같은 실행에서 `https://registry.npmjs.org/@playwright%2ftest` 등 패키지 메타데이터 요청은 계속 `EACCES`로 실패했다. npm과 독립적으로 Node DNS/TCP 진단을 실행해 DNS 조회 성공(`104.16.4.34`), TCP 443 연결의 `code=EACCES`, `syscall=connect`를 확인했다. TLS 인증서 검사·다운로드·패키지 설치·Argon2 빌드 이전 단계의 실패다.
- 현재 세션은 네트워크 제한과 쓰기 경계를 적용하며 실행 계정도 sandbox offline 사용자다. 따라서 **현재 명령 환경의 아웃바운드 연결 제한이 확인된 직접 차단 원인**이다. 일반 사용자 PowerShell에서의 비교 결과는 아직 받지 못했으므로 호스트 Windows 전체의 네트워크 정상 여부까지 확인한 것은 아니다. 정확한 방화벽 규칙은 조회 권한이 없어 미확인이다.

공식 [Windows sandbox 문서](https://learn.chatgpt.com/docs/windows/windows-sandbox)는 명령과 자식 프로세스에 파일·네트워크 경계가 적용되고, legacy sandbox가 별도 저권한 사용자·파일 권한 경계·방화벽을 사용한다고 설명한다. 위 판단은 이 설명과 로컬 계정·소켓 오류를 함께 대조한 것이며, 문서만으로 특정 로컬 방화벽 규칙을 확인했다고 간주하지 않는다.

실제 생성된 npm 로그(로컬 `.local` 경로, Git 제외):

- `.local/npm-cache/_logs/2026-11-20T13_31_27_256Z-debug-0.log`: `ignore-scripts`를 적용한 진단 시도. 로그 저장 성공, 각 레지스트리 GET은 `EACCES`.
- `.local/npm-cache/_logs/2026-11-20T13_35_03_091Z-debug-0.log`: `ignore-scripts` 없이 재시도. 동일 연결 실패, 설치 미완료.

실행한 독립 DNS/TCP 진단 명령(종료 코드 1):

```powershell
node -e "const dns=require('node:dns').promises; const net=require('node:net'); (async()=>{let address;try{address=await dns.lookup('registry.npmjs.org');console.log(JSON.stringify({stage:'dns',address:address.address,family:address.family}));}catch(e){console.log(JSON.stringify({stage:'dns',code:e.code,syscall:e.syscall}));process.exitCode=1;return;} const socket=net.connect({host:address.address,port:443});socket.setTimeout(5000);socket.once('connect',()=>{console.log(JSON.stringify({stage:'tcp',connected:true}));socket.end();});socket.once('timeout',()=>{console.log(JSON.stringify({stage:'tcp',code:'TIMEOUT'}));process.exitCode=1;socket.destroy();});socket.once('error',e=>{console.log(JSON.stringify({stage:'tcp',code:e.code,syscall:e.syscall,address:e.address,port:e.port}));process.exitCode=1;});})();"
```

### DockSlate·Docker·Compose·WSL 구분

- PATH의 Docker는 `D:\Program Files\DockSlate\bin\docker.exe`(DockSlate 0.1.9, 315,904 bytes)다. 이 파일의 ACL에는 Users ReadAndExecute가 있으며 실제 실행 후 DockSlate 오류 메시지를 출력한다. 실행 파일 자체를 시작하지 못한 상황과 구분한다.
- 이 진입점의 `--version`, `context show`, `info`, `compose version`은 모두 `액세스가 거부되었습니다. (os error 5)`와 **종료 코드 125**를 반환했다. 최초 기록의 setup 종료 코드 1은 이 실패를 감지한 PowerShell 스크립트의 코드이며 Docker 자체 코드는 125다.
- 설치 폴더에 동봉된 `libexec\docker.exe --version`은 Docker `29.8.2`, `libexec\cli-plugins\docker-compose.exe version`은 Compose `v5.6.0`을 반환했고 각각 종료 코드 0이었다. **Docker CLI·Compose 실행 파일 누락이나 실행 ACL 차단은 이 검사에서 재현되지 않았다.** 버전 조회만 했으며 다른 엔진·Context로 연결하거나 이 파일들로 리소스를 조작하지 않았다.
- `wsl --status`도 `Wsl/E_ACCESSDENIED`를 반환했다. Node `spawnSync`로 UTF-16 출력을 해석했을 때 원본 프로세스 상태는 `4294967295`(Windows signed `-1`)였다. 디코딩용 Node 명령은 실패를 종료 코드 1로 반환했다. WSL 설정·배포판·엔진을 변경하지 않았다.
- DockSlate 상태 폴더의 표시된 ACL에도 sandbox 그룹 Modify가 있었다. 그러나 DockSlate 진입점이 **어떤 내부 파일·프로세스·서비스 접근에서 실패하는지는 아직 특정하지 못했다**. WSL 진단 실패만으로 DockSlate의 모든 오류를 동일한 내부 동작 때문이라고 단정하지 않는다.
- 현재 계정에서 WSL 조회가 차단되고 Docker 진입점도 실패하므로 실제 DockSlate 엔진의 실행 여부, Docker Context 대상, 서버 버전, Compose의 엔진 연결은 미확인이다. `Get-NetTCPConnection` 역시 CIM 권한 오류로 실패했으므로 조회 결과가 없다는 이유로 55432 포트가 비어 있다고 판단하지 않았다.

### 재실행 명령·종료 코드

아래는 재진단에서 실제 확인한 결과다. 묶음 명령은 각 네이티브 명령 직후 `$LASTEXITCODE`를 출력해 개별 코드를 확인했다.

| 명령 | 종료 코드 | 결과·남은 원인 |
|---|---:|---|
| `whoami /user`, `whoami /groups` | 각각 0 | sandbox offline 계정·그룹 확인 |
| `Get-Acl -LiteralPath <npm-cache 및 _logs, DockSlate 실행 파일·상태 디렉터리>` | 0 | 대상 ACL 읽기 성공. ACL·소유권 수정 안 함 |
| 독립 Node DNS/TCP 진단(위 명령) | 1 | DNS 성공, TCP `connect`가 `EACCES` |
| `npm install --package-lock=false --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=5000 --cache .local/npm-cache` | 1 | 로컬 로그 생성 성공. 레지스트리 접속 차단으로 설치 실패 |
| `npm install --package-lock=false --cache .local/npm-cache --no-audit --no-fund --fetch-retries=0 --fetch-timeout=5000` | 1 | 네이티브 설치 스크립트를 막지 않은 재시도도 같은 연결 오류로 실패 |
| `docker --version` | 125 | DockSlate 진입점 접근 거부 |
| `docker context show` | 125 | 실제 Context 대상 미확인 |
| `docker info --format '{{.ServerVersion}}'` | 125 | 실제 엔진·서버 버전 미확인 |
| `docker compose version` | 125 | DockSlate 진입점 접근 거부 |
| `& 'D:\Program Files\DockSlate\libexec\docker.exe' --version` | 0 | `Docker version 29.8.2, build 7fc2dff` |
| `& 'D:\Program Files\DockSlate\libexec\cli-plugins\docker-compose.exe' version` | 0 | `Docker Compose version v5.6.0` |
| `wsl --status` | -1 | `Wsl/E_ACCESSDENIED`. Node에서 raw 4294967295 확인 |
| `Get-NetFirewallRule -DisplayName '*Codex*' -ErrorAction Continue` | 해당 없음(PS cmdlet 오류) | `HRESULT 0x80041003`, 방화벽 규칙 읽기 거부. 당시 후속 조회를 포함한 외부 PowerShell 종료는 0이었지만 이 조회는 실패 |
| `Get-NetTCPConnection -State Listen -LocalPort 55432 -ErrorAction Stop` | 1(외부 PowerShell) | `HRESULT 0x80041003`, 포트 상태 미확인 |
| `npm run build` | 1 | contracts 단계의 `tsc` 미설치. 타입 검사·번들 생성 미완료 |
| `npm run db:migrate` | 1 | `tsx` 미설치. DB 연결·SQL 적용 전 중단 |
| `npm run test:environment` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped. 실제 DB·엔진 검사는 아님 |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |
| `& .\scripts\setup.ps1` | 1 | Docker Context 검사에서 안전하게 중단. 설치·설정 생성·Compose·마이그레이션 단계 미도달 |
| PowerShell `Parser.ParseFile` | 0 | 수정 후 `setup.ps1 syntax OK` |

`Get-Acl`의 대상은 기존 npm 캐시와 `_logs`, DockSlate `bin\docker.exe`·`dockslate.exe`·`libexec\docker.exe`·Compose 실행 파일, `%LOCALAPPDATA%`의 `DockSlate`·`DockSlateData`·`dev.dockslate.desktop` 및 CLI 플러그인 디렉터리였다. 계정·ACL·설치 폴더의 메타데이터만 조회했으며 비밀 파일은 열지 않았다. 설치 안내가 참조한 `docs/results/windows-cli-contract.md`는 현재 설치 폴더에 없어 `rg`가 종료 코드 1을 반환했다. 없는 문서의 내용을 근거로 판단하지 않았다.

### 적용한 복구와 남은 경계

- `scripts/setup.ps1`의 기존 설치 명령에 `--cache .local/npm-cache`만 추가했다. 이 스크립트의 작업 디렉터리는 저장소 루트이므로 허용된 프로젝트 내부 캐시를 사용한다. `README.md`에 같은 내용을 반영했다.
- 신규 의존성 추가·버전 변경·lock 생성, 인증·DB·기술 스택 변경 없음. 기존 파일·캐시·컨테이너·볼륨 삭제 없음. 진단 로그는 보존했다.
- 관리자 실행, `takeown`/`icacls` 권한 변경, 방화벽·백신·ExecutionPolicy 완화, Codex 전역 설정·승인 정책 변경, Docker Context 전환·WSL 재설정·대체 엔진 사용은 하지 않았다.
- 네트워크 및 WSL/진입점 접근을 복구하려면 현재 명령 실행 환경 밖에서 원래 일반 사용자 계정의 동작과 관리 정책을 확인해야 한다. 비교를 위한 읽기 전용 진단 결과를 사용자에게 요청했다. 이 응답이나 승인된 실행 환경의 변경 없이 현재 세션에서 연결 제한을 해제할 수는 없다.
- **복구 완료로 판단하지 않는다.** 작업 1의 의존성 설치·빌드·마이그레이션 성공 기준을 충족하지 못했다. 작업 2 이후는 사용자 지시대로 시작하지 않았다.

## DockSlate 실행 후 재시도 — 2026-11-20 23:23 KST

사용자가 DockSlate를 실행했다고 알린 뒤 같은 작업 디렉터리에서 재확인했다. `whoami /user`의 실행 계정은 여전히 `codexsandboxoffline`이었다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `docker --version` | 125 | DockSlate CLI `액세스가 거부되었습니다. (os error 5)` |
| `docker context show` | 125 | 같은 접근 거부, Context 대상 미확인 |
| `docker info --format '{{.ServerVersion}}'` | 125 | 같은 접근 거부, 실제 엔진 연결 미확인 |
| `docker compose version` | 125 | 같은 접근 거부 |
| `npm install --package-lock=false --cache .local/npm-cache --no-audit --no-fund --fetch-retries=0 --fetch-timeout=5000` | 1 | 레지스트리 요청이 계속 `EACCES`로 실패 |
| `npm run test:environment` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 통과 |

독립 Node 진단에서도 DNS 조회(`104.16.9.34`)는 성공하고 TCP 연결은 `EACCES`, `syscall=connect`를 출력했다. 이번 npm 로그는 `.local/npm-cache/_logs/2026-11-20T14_23_02_663Z-debug-0.log`에 저장됐다.

DockSlate 실행만으로 현재 Codex 명령의 접근 제한이 해소되지는 않았다. 엔진 중단으로 단정하지 않으며 실제 엔진 연결은 여전히 미확인이다. 의존성 설치 실패가 유지되어 빌드·마이그레이션은 이번 재시도에서 반복 실행하지 않았다. 작업 1은 미완료이며 작업 2는 시작하지 않았다. 이번 변경은 이 결과 문서뿐이고, 기존 파일·데이터 삭제나 권한·보안 설정 변경은 없다.

## 일반 사용자 설치 성공 및 후속 검증 — 2026-11-20 23:29~23:34 KST

### 사용자가 제공한 일반 사용자 실행 결과

아래 결과는 사용자가 전달한 실제 셸 출력이며 Codex 계정에서 같은 명령이 실행됐다고 혼동하지 않는다.

| 명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `whoami` | 0 | `desktop-gkpc8p9\user` |
| `npm ping --fetch-retries=0 --fetch-timeout=5000` | 0 | npm 레지스트리 `PONG 186ms` |
| `docker info --format '{{.ServerVersion}}'` | 0 | Docker Engine `29.8.2` |
| `docker compose version` | 0 | Compose `v5.8.0` |
| `.\scripts\setup.ps1` | 0 | Context `default`, 208 packages 추가, 전체 빌드 성공, Hub 전용 PostgreSQL 컨테이너 Healthy, SQL 001~003 적용, 구조 검사 통과 |

설정 스크립트는 `.env`를 생성했고 `feedback-hub-postgres-1` 및 Hub 전용 볼륨·네트워크를 준비했다. 기존 리소스 삭제는 출력에 없다. npm은 Argon2/esbuild 설치 스크립트의 승인 미등록 경고를 출력했으며, 이를 해소하려고 `allowScripts`나 전역 실행 정책을 변경하지 않았다. 후속 실제 동작 검사로 필요한 런타임 상태를 확인했다.

일반 사용자 계정에서 레지스트리·Docker·Compose·설정 스크립트가 모두 성공했으므로 앞선 동일 도구의 실패를 호스트 Windows 전체의 파일 권한 손상이나 Docker Engine 미설치로 볼 근거는 없다. Codex의 별도 실행 계정·토큰·명령 경계와 구분되는 문제로 좁혀졌다.

### Codex 계정에서 실제 재검증

| 명령·검사 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run test:environment` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run verify` | 0 | 필수 파일 27개 확인 |
| `npm run db:migrate` | 0 | `DB migrations complete`. 이미 적용된 001~003을 다시 적용하지 않음 |
| Node의 `argon2.hash`/`verify` 호출 | 0 | `argon2 native hash/verify: true`. 해시·비밀번호 출력 안 함 |
| Node TCP `127.0.0.1:55432` 연결 | 0 | `PostgreSQL loopback TCP: connected` |
| `npm run build` | 0 | contracts·Widget 타입 검사 및 ESM/IIFE·API·Admin 전체 빌드 성공 |
| `npm run dev` | 1 | Admin Vite 의존성 최적화가 React/React DOM 파일을 `Access is denied`로 읽지 못함. Admin 하위 명령 종료 1 후 검증용 프로세스 중단 |
| Node `fs.realpathSync`/`readFileSync`로 같은 React 파일 확인 | 0 | 저장소 내부 일반 파일이며 Node는 읽기 성공. 외부 경로 링크 아님 |
| esbuild의 같은 파일 번들 진단(절대·상대 경로) | 1 | 두 방식 모두 native 파일 읽기 거부. 변경되지 않은 빌드 성공과 개발 의존성 최적화 실패를 구분 |
| `npm run start -w @feedback-hub/api` | 실행 중 | 컴파일된 API 시작, `http://127.0.0.1:4000/api/health` |
| Node fetch `/api/health` 및 응답 검증 | 0 | HTTP 200, `{"status":"ok","stage":"scaffold","feedbackImplemented":false}` |
| `npm run preview -w @feedback-hub/admin -- --host 127.0.0.1 --port 5174 --strictPort` | 실행 중 | 빌드 미리보기 `http://127.0.0.1:5174/` |
| Playwright `browser_navigate`·`browser_snapshot`·`browser_evaluate` | 도구 성공(셸 종료 코드 없음) | 실제 React Admin 제목·관리 메뉴·미구현 안내 렌더링 확인. 전체 기능 E2E가 아님 |

Admin 브라우저 콘솔의 오류 1개는 `/favicon.ico` 404였다. 앱 렌더링 오류로 혼동하지 않으며 범위 밖 아이콘 작업을 추가하지 않았다. Widget 빌드 산출물은 `widget.es.js`, `widget.iife.js`가 생성됐다. `.env` 내용은 직접 열거나 출력하지 않았고 마이그레이션·서버가 기존 설정을 사용하도록 실행했다. 설치 이후에도 lock 파일은 생성되지 않았다.

### 사용자 npm 승인과 도구 정책의 한계

사용자는 Codex가 npm 실행을 진행하도록 명시적으로 승인했다. 이에 `npm run dev`의 일반 사용자 실행을 요청했으나 실행 도구가 다음 정책으로 **명령 실행 전에 자동 거절**했다.

```text
approval policy is Granular(... sandbox_approval: false, rules: false ...);
reject command — you cannot ask for escalated permissions
```

사용자 승인 자체가 부족해서 다시 승인을 요구하는 상황이 아니다. 현재 도구가 제공하는 실행 정책 때문에 일반 사용자 명령으로 전환할 수 없었다. 이 요청은 실행되지 않았으므로 종료 코드나 정상 실행 결과가 없으며, 전역 설정·ACL·승인 정책을 수정하거나 다른 경로로 제한을 우회하지 않았다.

현재 API와 Admin 빌드 미리보기는 실행 확인했지만 **Vite 개발 페이지의 확인을 미리보기로 대체해 완료 처리하지 않는다**. 작업 1은 설치·빌드·마이그레이션·환경 검사 성공이 확인된 상태이며 개발 모드 제약만 남아 있다. 사용자 지시의 선행 조건을 유지해 작업 2는 아직 시작하지 않았다. 이번 소스 수정은 없고 README와 이 결과 기록만 갱신했다. 기존 파일·데이터 삭제 없음.

## 개발 모드 재확인 및 판단 정정 — 2026-11-20 23:39 KST

사용자가 일반 사용자 환경에서 실행한 `npm run dev`도 React 파일 읽기 거부로 종료 코드 1을 반환했다. 따라서 앞선 기록의 **esbuild 오류를 Codex 계정 제한만으로 설명한 판단은 충분하지 않았다**. 사용자 실행 계정에서 npm 레지스트리·Docker가 성공한 사실과 esbuild 읽기 오류의 원인은 구분해야 한다.

- 5174 포트는 Codex가 검증용으로 남겨 둔 Vite 미리보기 서버가 점유하고 있었다. Codex가 시작한 API·미리보기 세션만 종료했다. 기존 사용자의 프로세스·컨테이너를 종료하지 않았다.
- React 파일·esbuild 실행 파일은 일반 파일이며 외부 경로 링크나 `Zone.Identifier` 스트림이 없었다. 표시된 ACL은 읽기 허용 상태였고 `ESBUILD_BINARY_PATH`, `NODE_OPTIONS`는 설정되지 않았다.
- 재진단에서 esbuild 0.28.2의 표준입력 변환, package.json·App.tsx·React/React DOM 파일 읽기, React 번들링을 실제 호출했다. 모두 종료 코드 0이었다. 앞선 절대·상대 경로 번들 실패와 달리 이번에는 오류가 재현되지 않았다. **포트 점유가 파일 읽기 거부의 원인이었다고 추론하지 않는다.**
- 새 `npm run dev`는 API 4000 및 Vite 5174에서 계속 실행됐고 Admin 파일 읽기 오류가 출력되지 않았다. Node fetch가 API health 200, Admin HTML 200 및 `/@vite/client` 존재를 확인했다(종료 코드 0).
- Playwright에서 미리보기가 아닌 실제 Vite 개발 페이지에 접속해 React 화면을 확인했다. 이로써 작업 1의 API·Admin 개발 페이지·Widget 빌드 실행 조건을 실제로 확인했다. 실행 중 명령에는 종료 코드 0을 꾸며 기록하지 않는다.

의존성 설치·전체 빌드·PostgreSQL 초기 적용 및 재실행·환경 검사·개발 페이지 확인은 성공했다. 간헐 esbuild 오류의 최초 내부 원인은 미확인으로 남긴다. ACL·백신·방화벽·승인 정책 변경, 캐시/의존성 삭제, 버전 변경 없이 재실행했다.

## 작업 2 — 인증·세션·프로젝트 권한 구현 및 검증

### 변경 파일

| 파일 | 구현 내용 |
|---|---|
| `apps/api/src/app.ts` | Express 앱, 로그인·로그아웃·현재 사용자·프로젝트·멤버 API, Origin/CSRF·요청 제한·JSON 오류 응답 |
| `apps/api/src/auth.ts` | HttpOnly 쿠키의 서버 DB 세션 검증, HS256 JWT 필수 클레임·5분 제한·연동별 키 확인, provider/subject 매핑, 프로젝트 접근 검사 |
| `apps/api/src/bootstrap.ts` | 최초 로컬 관리자 Argon2id 및 초기 프로젝트·멤버십·연동 참조의 원자적 생성. 반복 생성 거부 |
| `apps/api/src/db.ts` | SQL 트랜잭션·실패 롤백·클라이언트 해제 |
| `apps/api/src/http.ts` | 공통 HTTP 오류·입력 검증 |
| `apps/api/src/index.ts` | 기존 환경 설정으로 Pool·앱 실행, 종료 시 연결 정리 |
| `apps/api/scripts/bootstrap.ts` | 숨김 비밀번호 입력·확인을 사용하는 1회 관리자 CLI. 비밀번호 명령행 인수 없음 |
| `apps/admin/src/api.ts` | 쿠키 인증 및 CSRF 헤더가 포함된 REST 호출. 인증 토큰 영구 저장 없음 |
| `apps/admin/src/App.tsx`, `styles.css` | 로그인·세션 확인·소속 프로젝트·로그아웃 화면 및 작은 화면 입력 배치 |
| `tests/auth.test.ts` | 실제 PostgreSQL의 API 통합 검사. 임시 계정·프로젝트는 외부 트랜잭션과 savepoint로 격리 |
| 루트 및 API `package.json` | `admin:bootstrap`, `test:auth` 실행 명령 추가. 신규 의존성·버전 변경 없음 |
| `docs/contracts/api.md`, `README.md`, 이 문서 | 세션 JSON·CSRF·CLI 계약·검증 상태 기록 |

기존 SQL 001~003·DB 구조·Argon2id/세션/JWT 인증 설계를 변경하지 않았다. 실제 외부 BoilerOps에 연결하거나 소스를 변경하지 않았다. 로컬 계정을 몰래 만들거나 기본 비밀번호를 넣지 않았다.

### 실제 실행 결과

| 명령·검사 | 종료 코드 | 실제 확인 |
|---|---:|---|
| `npm run build -w @feedback-hub/api` | 0 | 인증 서버 타입 검사·컴파일 |
| `npm run build` | 0 | 작업 2 변경 후 contracts·Widget ESM/IIFE·API·Admin 전체 타입 검사·빌드 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop apps/api/scripts/bootstrap.ts tests/auth.test.ts` | 0 | 일반 API 빌드 대상 밖인 CLI·인증 테스트도 타입 검사 |
| `npm run test:auth` | 0 | 최종 11 tests, 11 pass, 0 fail, 0 skipped. 상위 PostgreSQL 테스트 1개·하위 검사 9개·비대화형 CLI 거부 검사 1개 |
| `npm run test:environment` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run verify` | 0 | 필수 파일 27개 구조 확인 |
| 실행 중 API의 `/api/health`, `/api/v1/auth/me` 조회 | 0 | DB 연결 health 200, 미로그인 me 401, 공통 JSON 오류 |
| Playwright 개발 페이지 접속 | 도구 성공 | 로그인 라벨·비밀번호 입력·버튼 실제 렌더링 |
| Playwright 잘못된 로그인·320px 배치 검사 | 도구 성공 | 실제 API의 로그인 거부 안내 확인. viewport=320, scrollWidth=320 |
| 테스트 후 SQL 카운트 확인(Node pg 실행) | 0 | `local_accounts=0`, `auth_test_projects=0`. 검사 계정·프로젝트가 남지 않았음 |

카운트 진단의 첫 인라인 명령은 PowerShell 인용 오류로 종료 코드 1이었다. 단일 인용 here-string으로 바로잡아 위 조회가 종료 코드 0으로 실행됐다. DB 쿼리 자체의 오류나 데이터 삭제가 아니었다.

인증 통합 검사에서 실제 확인한 동작:

- 최초 관리자 생성 시 Argon2id·프로젝트 관리자 멤버십, 반복 생성·짧은 비밀번호 거부.
- 최초 관리자 CLI의 비대화형 실행 거부. 비밀번호 입력 없이 계정을 만들지 않음.
- 로그인 오류·Origin·잘못된 JSON, 오류 응답에 자격 증명 미노출.
- HttpOnly/SameSite 쿠키·세션 토큰 해시 저장·CSRF 거부·로그아웃 후 재사용 차단.
- 서로 다른 프로젝트 접근 차단, 멤버십 역할 변경 즉시 반영, 멤버 응답에 자격 증명 미포함.
- 잘못된 서명·issuer·audience·project_key·만료·수명 초과·미래/누락 iat·빈 sub·HS384 거부.
- provider가 다른 동일 sub의 별도 사용자 매핑, 반복 요청의 동일 매핑 재사용, JWT admin 주장으로 관리 API 승격 불가.
- 만료 세션·비활성 계정·중복 쿠키·잘못된 Bearer와 쿠키 혼합 거부.
- 연동 비활성화 및 임의 환경 변수 참조 거부, 반복 로그인 실패 429.

검사는 로컬 DB에서만 허용하며 테스트 입력은 같은 PostgreSQL 연결의 외부 트랜잭션 안에서 사용했다. 제품 코드의 트랜잭션 경계는 테스트 어댑터에서 savepoint로 격리하고 마지막 외부 트랜잭션만 롤백했다. 기존 데이터 DELETE/TRUNCATE·DB 삭제·초기화를 실행하지 않았다. 전체 기능 E2E와 동시 다중 연결 트랜잭션 회귀 검사를 통과했다고 주장하지 않는다.

### 작업 2 최초 검사 당시의 미검증 항목

- 실제 소유자가 최초 관리자 CLI에서 비밀번호를 입력해 영구 계정을 생성하는 흐름. 관리자 생성 함수 자체는 실제 DB 통합 검사로 확인했으나 대화형 숨김 입력 전체를 직접 실행하지 않음.
- 영구 계정의 브라우저 로그인 성공·로그아웃. API 세션 로그인/로그아웃은 실제 DB로 확인했고 브라우저는 로그인 실패·화면 배치만 확인함.
- 피드백·첨부·댓글·알림·ZIP 객체의 권한은 후속 작업 범위이며 아직 구현·검증하지 않음.

## 사용자 제공 관리자 환경 설정 연결 — 2026-11-21

사용자가 `.env`에 관리자 설정을 추가했다고 알렸다. 비밀값을 출력하지 않고 런타임에서 존재 여부와 비밀번호 정책 충족 여부만 검사했다. `ADMIN_ID_present=true`, `ADMIN_PW_present=true`, `ADMIN_PW_meets_minimum=false`였다. DB 로컬 계정 수는 0이었고 API·Admin은 각각 HTTP 200이었다.

기존 CLI는 로그인 이름 인수와 숨김 비밀번호 입력만 지원했으므로 사용자가 추가한 환경 설정을 사용하지 못했다. `readBootstrapEnvironment`와 CLI 분기를 추가해 인수가 없으면 두 환경 값을 함께 사용하도록 했다. 로그인 이름 인수를 지정하면 기존 숨김 입력을 유지한다. 서버 자동 계정 생성·기본 비밀번호·기존 계정 재설정 기능은 추가하지 않았다.

| 변경 파일 | 내용 |
|---|---|
| `apps/api/src/bootstrap.ts` | 환경 설정 쌍 검사·입력 구성. 기존 Argon2id·12~128자·1회 생성 검증 유지 |
| `apps/api/scripts/bootstrap.ts` | 환경 설정으로 비대화형 최초 생성 지원, 출력에 설정 값 미포함, 기존 터미널 모드 유지 |
| `tests/auth.test.ts` | 환경 설정을 통한 DB 생성 검사, 값 누락·비밀번호 공백 보존·짧은 비밀번호 거부 및 출력 비노출 검사. CLI 테스트는 사용자의 실제 관리자 환경 값을 상속해 계정을 만들지 않도록 빈 테스트 값을 명시 |
| `README.md`, `docs/contracts/api.md`, 이 문서 | 환경 설정 사용법·실제 실패 원인·검증 결과 기록 |

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| 비밀값 없는 환경 존재·정책 검사(Node dotenv) | 0 | 두 키 존재, 비밀번호 길이 정책 미충족 |
| `npm run test:auth` | 0 | 13 tests, 13 pass, 0 fail, 0 skipped |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop apps/api/scripts/bootstrap.ts tests/auth.test.ts` | 0 | CLI·검사 코드 타입 확인 |
| `npm run admin:bootstrap` | 1 | 실제 사용자 환경을 읽었으나 `비밀번호는 12~128자여야 합니다.`로 생성 거부. 실제 값 출력 없음 |
| `npm run build -w @feedback-hub/api` | 0 | 환경 설정 지원 변경 후 API 빌드 통과 |
| 생성 시도 후 로컬 계정 수 조회(Node pg) | 0 | `local_accounts=0`. 거부된 입력으로 계정이 만들어지지 않음 |

사용자 `.env` 및 `.env.example` 내용은 변경하지 않았다. 비밀번호 길이 조건을 낮추지 않았고 DB 구조·인증 방식·의존성·lock 변경 및 기존 데이터 삭제는 없다. 현재 설정으로 계정을 생성했다고 보고하지 않는다. 사용자가 ADMIN_PW를 기존 규칙에 맞게 변경한 뒤 생성·성공 로그인 검증을 이어가야 한다.

## 비밀번호 수정 후 관리자 생성·브라우저 검증 — 2026-11-21

사용자가 ADMIN_PW를 수정했다고 알린 뒤 같은 CLI를 다시 실행했다. `.env` 값·세션 토큰·해시는 출력하지 않고, 프로그램이 사용자 설정을 읽어 실제 로컬 관리자 계정 생성과 인증에 사용하도록 했다.

| 명령·검사 | 종료 코드 | 결과 |
|---|---:|---|
| `npm run admin:bootstrap` | 0 | `최초 관리자 생성 완료`. 사용자 설정의 1회 영구 계정 생성 |
| Node fetch 로그인→me→CSRF 로그아웃→me | 0 | 상태 코드 200→200→200→401. 비밀번호·쿠키 값 출력 없음 |
| 첫 Playwright headless 로그인 검사 | 1 | 로그인 단계 TimeoutError. 성공으로 처리하지 않음 |
| 세부 단계 추가 후 Playwright 재검사 | 1 | login-form 단계 TimeoutError |
| PowerShell 파이프 인코딩 진단 | 0 | `$OutputEncoding.WebName=us-ascii`, `koreanPipePreserved=false` |
| ASCII 선택자를 사용한 Playwright 로그인·세션·로그아웃 검사 | 0 | 로그인 200, me 200, 프로젝트 소속 확인, HttpOnly/SameSite=Lax, 로그아웃 200, 재조회 401 |
| `npm run test:auth` | 0 | 영구 관리자 생성 이후에도 13 tests, 13 pass, 0 fail, 0 skipped |
| `npm run test:environment` | 0 | 6 tests, 6 pass, 0 fail, 0 skipped |
| `npm run verify` | 0 | 필수 파일 27개 구조 검사 |
| 일반 DB 연결의 계정·검사 프로젝트 수 조회 | 0 | `local_accounts=1`, `auth_test_projects=0` |

브라우저 자동화의 한글 라벨을 PowerShell here-string으로 Node에 전달하는 과정에서 ASCII 인코딩으로 손상시켜 선택자가 일치하지 않았다. 같은 브라우저·서버에서 ASCII 입력 이름/DOM 선택자를 사용한 재실행이 통과했다. 애플리케이션 로그인 실패와 자동화 입력 오류를 구분하며 전역 콘솔 인코딩·보안 설정은 바꾸지 않았다. 초기 실패는 위 표에 보존했다.

## 클라이언트 환경 변수 노출 검사 — 2026-11-21

사용자가 브라우저 공개 환경 변수 접두사의 노출 위험을 지적했다. 정적 확인에서 Admin의 환경 참조는 `import.meta.env.VITE_FEEDBACK_API_BASE_URL`이었고, Widget은 환경 변수를 읽지 않았다. Vite 구성에 `process.env` 전체를 브라우저에 삽입하는 define 또는 envPrefix 확장은 없었다. ADMIN_PW·DB URL·JWT 서명 키는 Node 서버/CLI에서만 사용한다.

실제 런타임의 VITE_ 변수 이름만 조회한 명령도 종료 코드 0이었다. `VITE_FEEDBACK_API_BASE_URL`, `VITE_FEEDBACK_PROJECT_KEY` 두 이름만 확인됐고 예상 밖 공개 변수 이름은 없었다. 값은 출력하지 않았다.

가짜 ADMIN_ID·ADMIN_PW·JWT 키·DB URL을 테스트 프로세스에 주입하고 Admin·Widget의 실제 Vite 빌드를 메모리에서 생성했다. `envDir:false`로 실제 `.env` 로드를 비활성화하고 `write:false`로 기존 산출물을 덮어쓰지 않았다. 공개 VITE_FEEDBACK_API_BASE_URL 검사값이 Admin 결과에 포함되는지도 확인해 검사가 빈 출력만 검사한 것이 아님을 확인했다.

- 일회성 Node 검사: 종료 코드 0. Admin `serverValuesExposed=false`, `publicValueIncluded=true`; Widget `serverValuesExposed=false`.
- 회귀 검사 `tests/client-env.test.mjs` 및 `npm run test:client-env` 추가: 종료 코드 0, 1 test, 1 pass, 0 fail.
- `README.md`와 `docs/architecture/data-and-auth.md`에 공개/서버 환경 변수 경계와 검사의 한계를 기록했다. 기존 인증·DB 구조·Vite 구성·의존성 버전·lock 변경과 파일·데이터 삭제는 없다.
- 실제 비밀값과 산출물의 일치 검사, 과거 배포 자산 감사, 향후 모든 종류의 유출 경로 검증을 수행한 것은 아니다. Git 제외 설정만으로 브라우저 노출을 방지한다고 판단하지 않는다.

근거: [Vite 환경 변수](https://vite.dev/guide/env-and-mode#env-variables), [envDir 설정](https://vite.dev/config/shared-options#envdir). 공식 문서도 VITE_ 변수의 브라우저 노출과 민감값 사용 금지를 명시한다.

## 단계별 상태와 후속 경계

1. 작업 1의 설치·DB 준비·전체 빌드·마이그레이션·API health·실제 Vite 개발 페이지 확인은 완료. 같은 설치·DB 초기화를 반복할 필요 없음. 간헐 esbuild 읽기 오류의 내부 원인은 미확정으로 기록 유지.
2. 작업 2의 실제 관리자 생성·브라우저 로그인·로그아웃 검증까지 완료. 관리자 생성 명령을 반복 실행하거나 기존 계정을 재설정할 필요 없음.
3. 작업 2 추가 인증·권한 검증 완료: [명령·실패 이력·최종 API/브라우저 결과](02-auth-verification.md). 기존 성공 기록은 유지한다.
4. 작업 3~9는 위 개별 결과의 실제 API/브라우저·빌드·타입·권한·비밀값 대조를 통과했다. 성공 기록과 초기 실패 이력은 유지한다.
5. 작업 10도 두 프로젝트·세 Hub 계정/요청자 JWT의 전체 Playwright 업무 E2E 및 최종 npm test를 통과했다. [상세 명령·종료 코드](10-e2e.md), [작업 9 실행 로그](09-validation.log), [작업 10 실행 로그](10-validation.log)를 보존했다.
6. [BoilerOps 최초 실행 기록](11-boiler-ops-integration.md)의 프로젝트 밖 편집 거부 이후, 사용자 제공 ZIP의 분리된 후보에서 승인된 PyJWT·uv.lock 변경과 실제 로컬 연동을 수행했다. [최신 명령·종료 코드·브라우저 결과](12-boiler-ops-archive.md). 실제 Kafka/모델/운전 데이터 전체 회귀와 운영 배포는 미검증이다.

Hub 단독 검증과 BoilerOps의 로컬 피드백 연동 통과/운영 회귀 미검증을 구분한다. 승인된 PyJWT 외 의존성 추가·버전 변경·lock 갱신은 실행 전에 별도 승인이 필요하다. 현재 Hub lock이 없어 설치 버전의 재현성 역시 확보되지 않았다.

## 컨테이너 시작 후 최종 환경 재확인 — 2026-11-22

사용자가 기존 중지 컨테이너를 시작한 뒤 PostgreSQL TCP 연결·API health 200·실제 DB 통합/전체 E2E가 통과했다. 기존 설치·마이그레이션 성공 기록을 유지하며 불필요한 재설치/DB 초기화를 하지 않았다.

DockSlate 도구 3개의 크기·SHA-256은 기존 매니페스트와 일치했다. 재검사 명령은 D:/Program Files/DockSlate/bin/docker.exe의 아래 하위 명령이다.

| 명령 | 실제 프로세스 종료 코드 | 결과 |
|---|---:|---|
| docker context show | 125 | DockSlate CLI 접근 거부, os error 5. 실제 Context 미확인 |
| docker info --format '{{.ServerVersion}}' | 125 | 같은 접근 거부. Engine 직접 연결 검사 미완료 |
| docker compose version | 125 | 같은 접근 거부. Compose CLI 연결 미완료 |

첫 진단 PowerShell은 ErrorActionPreference=Stop 때문에 native stderr에서 종료 코드 1로 중단됐다. 이후 이 진단 프로세스에서만 stderr를 수집해 각각의 실제 종료 코드 125를 확인했다(진단 명령 자체는 0). 이는 보안/ACL/샌드박스 설정 완화가 아니며 실패를 통과로 바꾼 것이 아니다. 관리자 권한 상승·컨테이너/볼륨 조작 없이 검사했고 CLI 내부의 정확한 거부 지점은 여전히 미확정이다. DB 접속 복구와 이 실행 계정의 CLI 제약을 구분한다.

## 2026-11-23 재개 결과

사용자가 기존 컨테이너를 시작한 뒤 실제 PostgreSQL 트랜잭션을 사용하는 BoilerOps HTTP·PyJWT·브라우저 통합 검사가 종료 코드 0(1 test/1 pass)으로 통과했다. 기존 설치·빌드·마이그레이션·작업 1~10의 성공 기록은 유지하며 재설치/초기화를 반복하지 않았다. 새 후보의 타입·프로덕션 빌드도 각각 0이었다. [연동 명령·실패 이력·남은 경계](12-boiler-ops-archive.md)를 확인한다.

이번에는 DockSlate docker.exe의 SHA-256이 기존 기대값과 달랐다. 관찰된 제품 버전은 0.1.13이며 변경 원인은 미확정이다. [기대값과 관찰값](12-dockslate-integrity-change.json)을 보존하고 CLI를 실행하지 않았다. Engine/Compose 직접 연결 검증 완료로 표시하지 않는다. 실제 사용하지 않는 DockSlate 파일만 통합 검사의 실행 대상에서 제외했으며 사용한 런타임·패키지·브라우저·PyJWT는 기존 기대 해시와 대조했다.

출시 전 요청 항목 18개는 [보안·운영 점검](13-release-readiness.md)에 기록했다. 비밀값의 클라이언트 결과물 일치 검사는 통과했지만 현재 DB 역할의 superuser 권한은 실패다. 원격 GitHub 전체 이력·백업 복원·운영 Kafka/AI·배포/롤백은 미검증이며 운영 준비 완료로 표시하지 않는다. 기존 데이터/컨테이너 삭제·운영 권한 변경·배포·Push 없음.

## 사용자 요청 재검증 — 2026-11-23

[재검증 결과](14-reverification.md)에 이번 명령·실제 종료 코드·브라우저/DB 결과와 미해결 상태를 기록했다. Hub API 31개, 환경 6개, BoilerOps 기존 회귀 170개·실제 JWT 5개 그룹, 양쪽 타입/빌드, 새 브라우저 업무 및 ZIP 자산 해시 검사는 종료 0이었다. 전체 npm test는 DockSlate 기존 기대 해시 불일치로 종료 1이며 통과로 처리하지 않는다. DB 역할의 superuser 권한 검사도 실패 상태다.

전달 패치 적용 검사에서 v1의 형식 오류(128)를 발견해 기존 파일을 보존한 v2를 만들었다. 원본 ZIP 복사본에 git -c core.autocrlf=false apply --check/apply를 실제 실행했고 각각 0, 적용한 242개 파일이 기존 전달 ZIP과 바이트까지 같았다. 전역 Git 설정·원본 저장소·인증/DB·의존성/lock 변경과 삭제는 없다. 과거 성공 기록을 이번 전체 검증 성공으로 재사용하지 않는다.

## 실제 Kafka·AI·백업 복원 — 2026-11-24 실행, 2026-11-25 정리

[상세 명령·종료 상태·실패 이력·리소스 해시](15-kafka-ai-backup.md)에 실제 실행 범위를 기록했다. 기존 성공 기록을 유지하고 새로 다음 검사를 통과했다.

| 명령 | 종료 코드 | 확인한 동작 |
|---|---:|---|
| python -u -X utf8 .local/boiler-ops-archive/check-real-ai.py | 0 | 실제 Ollama 질문 2개·센서 근거·읽기 전용 도구·Trace 소유자 권한 |
| python -u -X utf8 .local/boiler-ops-archive/check-real-kafka.py | 0 | 실제 SASL Kafka→기존 replay/consumer→HTTP/WebSocket 16행, 잘못된 이벤트 3건 거부 후 17행 복구, 소비자 쓰기 차단, Kafka 값 기반 실제 AI 답변, 검증용 API 재시작·Trace/세션 검사 |
| node .local/boiler-ops-archive/backup-restore.mjs | 0 | 읽기 전용 원본 스냅샷과 첨부 포함 복사본을 새 DB 두 개로 복원. 16개 테이블 데이터/스키마·이미지 해시·복원 계정 로그인/로그아웃 |
| pg_dump / pg_restore | 각각 0 | 덤프·복원 각 2회. 공식 17.12 클라이언트의 배포처 SHA-256과 실행 파일/DLL 검증 후 사용 |

최초 PostgreSQL/Kafka 연결 거부·테스트 환경 OS 프로필 누락에 따른 AI 500·임시 Ollama 종료에 따른 Kafka 통합 AI 503은 실패 이력으로 보존했다. 사용자의 기존 컨테이너 시작과 검증용 도구 수정/서버 재시작 후 재실행했다. 기대 해시 변경·보안 설정 완화·실패 은폐는 하지 않았다.

새 테스트 DB 2개와 검증 토픽 2개·비공개 백업·모델 복사본은 보존했다. 기존 컨테이너/볼륨·원본 데이터 삭제 없음. 이번 실행의 브로커 장애 재시작·새 브라우저 렌더링·정기/외부 백업·역할/ACL 복원·운영 배포 롤백은 미검증이다. DB superuser 권한과 전체 npm test의 DockSlate 해시 실패는 여전히 미해결이다.

## 주석 분류·신규 주석 금지 — 2026-11-24 실행, 2026-11-25 정리

[24개 개별 분류·조치·검증](16-comment-review.md)에 Tautology 11개·Stale 1개·Excuse 1개·Decision Record 11개를 기록했다. 수정 가능한 주석 11줄을 삭제하고 결정은 ADR 4개로, 댓글 멱등성의 미해결 구현은 로컬 이슈 1개로 이관했다. 적용 SQL의 13줄은 원본 보존 규칙으로 남기고 해시/개수 기준선을 동결했다. 전체 삭제 시 감소 추정치는 24줄이며 이번 실제 삭제는 11줄이다.

scripts/check-comments.mjs 및 기준선으로 신규/변경/증가 주석을 차단하고 npm run lint·build·전체 test에 연결했다. [저장소 /delete-comment 스킬](../../skills/delete-comment/SKILL.md)을 만들고 AGENTS.md/README에 사용 경로를 연결했다. 원격 GitHub 이슈/PR이나 전역 스킬 설정은 변경하지 않았다.

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| npm run test:comment-policy | 0 | 5 tests/5 pass. 토큰 오탐 방지 및 기준선 증가/변경/삭제 검사 |
| npm run test:environment | 0 | 6 tests/6 pass |
| npm run build | 0 | 표기/주석 lint, contracts/Widget/API/Admin 타입·빌드 |
| npm run verify | 0 | 필수 파일 27개 구조 검사. 기능 검증으로 간주하지 않음 |
| 공식 skill-creator/scripts/quick_validate.py skills/delete-comment | 0 | Skill is valid! |
| npm run lint | 0 | 최종 표기·주석 검사 통과, 신규 0개/기존 13개. 적용 SQL 세 파일 해시 불변 |

[명령 종료 기록](16-command-results.json), [최종 확인](16-final-validation.json)에 근거를 남겼다. Chrome 구성 파일의 기존 해시 목록에서 사라진 항목은 실패 상태로 유지했고, 브라우저를 실행하지 않는 이번 린트/빌드만 검증된 Node 리소스로 수행했다. 전체 테스트·운영 준비 완료로 확대하지 않는다.

## 로컬 DB 과다 권한 해소 — 2026-11-25

[실제 전환·검증·실패 이력](17-database-runtime-role.md)에 기록했다. 복원 DB에서 제한 역할을 먼저 검증한 뒤 로컬 Hub API의 DATABASE_URL을 feedback_hub_app으로 전환했다. 마이그레이션/최초 관리자/자료 준비는 별도 MAINTENANCE_DATABASE_URL을 사용한다. 기존 관리자 계정·테이블·SQL 마이그레이션·업무 데이터·컨테이너·볼륨 삭제/변경은 없다. 새 역할과 필요한 권한을 부여하고 로컬 접속 설정만 분리했다.

| 명령·검사 | 종료 코드 | 결과 |
|---|---:|---|
| node .local/run-db-permissions.mjs | 0 | 실제 제한 계정 접속·비밀번호 오류·SQL 차단·피드백/파일/댓글/알림/ZIP/재요청 등 5 tests/5 pass |
| npm run db:check | 0 | 실제 원본 API 계정의 관리자 속성·소유권·특권 상속 모두 없음 |
| npm run build / test:environment / test:comment-policy | 각각 0 | 전체 빌드, 환경 7개·주석 정책 5개 통과 |
| npm run test:client-env / test:client-secrets / check:client-secrets | 각각 0 | 관리 URL/비밀번호를 포함해 환경값 비노출·마스킹·Hub/Widget 실제 산출물 검사 |
| npm run db:migrate / verify | 각각 0 | 관리 접속으로 기존 마이그레이션 확인, 필수 파일 27개 구조 검사 |
| node --import tsx --test --test-concurrency=1 tests/auth.test.ts tests/comments.test.ts tests/notifications.test.ts tests/workflow.test.ts | 0 | 기존 인증·댓글·알림·상태 API 31 tests/31 pass. 자료 준비는 관리 트랜잭션 후 롤백 |
| tsc --noEmit --strict ... 변경한 CLI/테스트 | 0 | 타입 검사 통과 |
| 실제 Playwright MCP 브라우저 | 해당 없음 | 로그인 200·me 200·로그아웃 200·이전 세션 401 |
| 실제 빌드 서버 시작 및 관리자 접속 주입 차단 검사 | 각각 0 | 원본 DB의 제한 API 연결 확인. 관리자 접속 주입 자식 종료 1과 포트 미개방을 예상대로 확인 |
| node .local/boiler-ops-archive/check-release.mjs --db-transition | 0 | 현재 DB 최소 권한 통과·세 클라이언트 빌드 17개에 서버 비밀값 일치 없음 |
| node .local/revoke-db-test-access.mjs | 0 | 복원 DB 임시 앱 권한 회수. 원본 앱 접근 유지, 데이터 삭제 없음 |

새 테스트의 최초 입력/판정 오류와 브라우저 쿠키 조회 경로 오류는 실패 기록으로 보존했다. 성공한 실제 종료 상태를 확인한 뒤 전환했다. API는 시작 전에 실 DB 역할을 검사하므로 관리자 접속 설정으로 되돌려 실행해도 서버가 열리지 않는다. 현재 로컬 DB의 superuser 접속 문제는 해결 완료다. 임시 서버는 종료했고 기존 백업·복원 DB·검증 자료를 보존했다. 정기/외부 백업이나 운영 배포 전환을 수행했다고 표시하지 않는다.

## 운영 안정성 보완 — 2026-11-25~26

[구현·정책·변경 파일·실패 이력·남은 위험](18-operational-stability.md)에 기록했다. 사용자 지정값인 IP 300회/60초, 프로젝트·사용자 120회/60초, 프로젝트 2 GiB를 환경 변수로 반영했다. 저장량은 이미지/첨부/DOM/HTML과 피드백·댓글 UTF-8 본문을 합산하며 동시 쓰기도 프로젝트 DB 잠금으로 제한한다. 새 SQL 004와 Admin/Widget 재시도 키로 댓글 응답 유실·동시 요청의 중복을 막았다. 기존 인증·DB 권한 분리·SQL 001~003·데이터 보존 경계를 유지했다.

| 검증 명령/범위 | 종료 코드 | 실제 결과 |
|---|---:|---|
| `npm run db:migrate`, `npm run build` | 각각 0 | 새 댓글 열/인덱스 추가, lint·contracts·Widget·API·Admin 빌드 |
| `npm run test:operational`, DB 재시작 후 최종 재실행 | 각각 0 | 실제 제한 계정·다중 연결의 한도/우회/격리/동시 댓글·저장 검증 13 tests/13 pass |
| 기존 인증·댓글·알림·상태·스냅샷·ZIP API 회귀 | 0 | 36 tests/36 pass. 관리 테스트 트랜잭션은 롤백 |
| 기존 피드백 API 선택 회귀 | 0 | 5 tests/5 pass. 직접 Chrome 브라우저 하위 검사는 제외했음을 명시 |
| 환경/주석 정책/클라이언트 환경/비밀값 검사 | 각각 0 | 7개/5개/1개/2개 및 현재 Hub/Widget 산출물 5개의 실제 비밀값 미일치 |
| `npm run db:check`, 타입 검사, `npm run verify` | 각각 0 | 제한 역할 유지, 변경 테스트 타입, 구조 확인 |
| 실제 Playwright MCP Admin·Widget | 해당 없음 | DB 커밋 후 응답 중단→동일 키 재전송, 각각 201→200·댓글 한 개 |
| 실제 컴파일된 API 시작/데이터·첨부 보존/임시 권한 회수 | 각각 0 | 원본 health 200·제한 계정. 원본 데이터 수 불변, 기존 첨부 3개 해시 일치, 검증 DB 권한 회수 |
| 마지막 회귀의 DB 중지 상태 재실행 | 1 후 복구 0 | ECONNREFUSED를 보존. 사용자가 기존 컨테이너 시작 후 13+36+5 최종 통과 |
| `npm test`, 직접 Chrome 리소스 사전 검사 | 각각 1 | 기존 DockSlate 해시 불일치·고정 Chrome 서명 파일 부재. 실행/검사 경계 유지 |

전체 npm test·기존 전체 E2E 재통과로 확대하지 않는다. 요청량은 단일 프로세스이며 재시작/여러 프로세스 합산·물리 디스크 한도는 별도 위험이다. 댓글 키 없는 구버전 호출과 페이지 재로드 후 키 복구는 보장하지 않는다. 이번 작업에서 정기 백업·운영 배포·Git Push·BoilerOps 원본 반영은 수행하지 않았다.

## 정기·외부 백업 준비 및 실제 로컬 검증 — 2026-11-26

[구현·변경 파일·검증·최초 실패·남은 단계](19-scheduled-backups.md)와 [실행 절차](../security/backups.md)에 기록했다. 사용자 지정 정책인 매일 03:00 Asia/Seoul·30일을 환경 변수에 반영했다. 외부 경로는 미확정이므로 예약을 등록하지 않았고 활성화 플래그는 false다. 기존 백업을 삭제하지 않는다.

| 명령/검사 | 종료 코드 | 결과 |
|---|---:|---|
| `npm run backup:create` | 0 | 원본 DB 16개 테이블의 읽기 전용 스냅샷 덤프·파일/manifest SHA-256 봉인 |
| `npm run backup:plan` | 0 | daily·03:00·Asia/Seoul·30일. 외부 미지정·예약 비활성·자동 삭제 없음 |
| `npm run test:backup` | 0 | 3 tests/3 pass. 설정·봉인·변조·경로·예약 차단·실패 CLI/비밀값 비노출 |
| `npm run test:backup:integration` (BACKUP_INTEGRATION_TEST=true) | 0 | 8 tests/8 pass. 실제 DB/첨부·동시 쓰기·격리 복원·native 실패·기존 정상 백업 보존 |
| 실제 `node scripts/backup.mjs verify/restore` CLI | 각각 0 | 검증 파일 4개, 새 DB에 16개 테이블·PNG/DOM/HTML 3개 복원 및 행/스키마/해시 일치 |
| 누락 첨부 설정의 실제 backup CLI / native 출력 충돌 | 각각 1 예상, 실제 1 | 파일 삭제 없이 실패 주입. ENOENT/assets와 pg_dump 종료 1 감지·이전 정상 백업 보존 |
| `npm run build`, `test:environment`, `db:check` | 각각 0 | 전체 빌드·환경 7개·기존 제한 실행 계정 유지 |
| `node .local/backup-final-state.mjs` | 0 | 정상 원본 백업 재해시·원본 피드백/댓글/첨부 수 0 유지·복원 DB 5개 보존·외부/예약 비활성 |

원본 첨부가 0개여서 새 복원 DB에만 비어 있지 않은 PNG·DOM·HTML·본문 자료를 추가해 재검증했다. 스냅샷 이후 추가한 자료는 복원본에서 제외됐다. 외부 경로 복사 코드는 로컬 격리 폴더에서 검증했으며 실제 외부 보관 성공으로 표시하지 않는다. 원본 DB/첨부와 기존 정상 백업을 덮어쓰거나 삭제하지 않았다. 새 의존성·SQL/인증·권한 구조·BoilerOps 원본 변경 없음.

외부 경로 확정·실제 외부 복사/해시 검증 후에만 예약 활성화/OS 등록·실제 정기 실행을 진행한다. 30일 자동 삭제, 암호화·원격 동기화 완료·운영 전환/복구 시간은 검증 완료로 표시하지 않는다. 이번 작업에서 운영 배포·Git Push·데이터 삭제·BoilerOps 원본 반영은 수행하지 않았다.

### 백업 작업의 현재 단계 종료 — 2026-11-26

사용자 지시에 따라 로컬 백업·무결성·격리 복원 성공 결과를 유지하고 백업 작업을 현재 수준에서 종료했다. 외부 경로 요청을 중단하고 BACKUP_EXTERNAL_DIR 공백·BACKUP_SCHEDULE_ENABLED=false·자동 삭제 비활성을 유지한다. 기존 DB·첨부·백업 파일을 보존한다. 외부 백업·예약·보존 정책은 실제 운영 배포 준비 시 별도로 검토하며 현재 기능/BoilerOps 로컬 연동 점검의 선행 조건으로 삼지 않는다. [19번 현재 상태](19-scheduled-backups.md)에 반영했다.

## 기능·BoilerOps 연동 점검 재개 — 2026-11-26

[20번 결과](20-integration-check.md)에 기록했다. 별도 BoilerOps 후보의 이전 SDK가 댓글 재시도 키를 보내지 않는 차이를 확인해 현재 Hub SDK를 새 고정 자산·SRI로 연결했다. 이전 자산·전달 ZIP/패치와 원본 저장소는 보존했다. 원본 HEAD는 기존 값이고 원본에는 아직 피드백 연동 파일이 없다. Git 도구 해시가 달라 git status를 실행하지 않았으므로 원본 작업 트리 전체가 깨끗하다고 주장하지 않는다.

Hub API 회귀 36개·실제 PyJWT 5개 그룹·후보 타입/프론트 빌드·새 세션의 HTTP/실제 브라우저 연동 1개가 각각 종료 0으로 통과했다. 실제 호스트 화면에서 응답 유실 후 동일 댓글 재전송 201→200·댓글 한 개, 접수/자료·담당/멘션·내부 메모 격리·상태/재요청·증빙·ZIP·로그아웃 후 이전 JWT의 호스트 프록시 401을 확인했다. ZIP은 공개 댓글 3개·자료 3개·내부 표식 제외와 응답/파일 SHA-256이 일치했다.

초기 자동화 선택자·종료 순서 실패는 성공 처리하지 않고 보존한 뒤 새 세션으로 재검증했다. 합성 모니터링 WebSocket 경고도 로그에 남겼고 실제 Kafka/AI를 이번에 다시 검증했다고 주장하지 않는다. 원본 적용·새 전달물 패키징·전체 npm test·운영 배포/롤백은 이번 결과에 포함하지 않는다. 백업 작업은 현 단계 종료 상태로 유지했다.

## BoilerOps 원본 적용 준비 — 2026-11-27

[21번 결과](21-original-integration-ready.md)에 Git 실행 파일 검사, 원본 비교, 전체 테스트 실패 분리와 [원본 적용 준비 절차](21-boiler-ops-apply.md)를 기록했다. 변경된 SHA-256은 Git 실행 파일이며 설치 버전은 2.56.0에서 2.56.1로 달라졌다. 실행 전 네 실행 파일의 유효한 Authenticode 서명·버전·크기·해시를 확인하고 별도 목록에 기록했다. 기존 기대 해시는 보존했다. 공식 압축 파일 수신은 실패했으며 배포 압축 파일과의 바이트 일치까지 주장하지 않는다.

원본 HEAD는 36186b58e965cff0bae0e8cbb6191433bcba2cc0 그대로다. 원본 git status는 소유자 검사에서 종료 128로 차단됐으며 신뢰 예외를 추가하지 않았다. 후보의 112개 차이 중 82개 줄바꿈 차이를 제외하고 연동에 필요한 15개 파일만 [v3 패치](boiler-ops-feedback-integration-v3.patch)로 확정했다. SDK 0.1.0의 새 자산 해시·SRI, 서버 전용 환경 예시, 기존 승인 PyJWT 2.15.1만 포함하며 실제 환경 파일은 제외했다.

| 검증·명령 | 종료 코드 | 실제 결과 |
|---|---:|---|
| 원본 공개 소스 사본의 git apply 검사·적용·역방향 검사 | 각각 0 | 15개 파일 적용. 적용본 238개 예상 해시·원본 231개 불변 |
| 적용본 scripts/check-feedback.py / scripts/check-security.py | 각각 0 | 실제 ASGI·PyJWT 5개 그룹 / 기존 보안 70개 |
| 적용본 프론트 tsc / Vite build | 각각 0 | 타입·빌드 통과. 기존 검증 의존성 재사용·설치 없음 |
| 기존 Hub 인증·댓글·알림·상태 API 선택 회귀 | 0 | 31 tests/31 pass. 테스트 트랜잭션 롤백 |
| 전체 TypeScript 테스트 타입 검사 | 0 | 타입 검사만 통과 |
| 기존 Node npm CLI로 전체 npm test | 1 | 첫 PowerShell 리소스 검사기의 실행 정책 차단. 전체 기능 테스트 미실행 |
| 독립 리소스 해시 대조 | 1 | DockSlate 1개 불일치. Chrome 267개 없음·3개 불일치. 기대값 유지·해당 실행 파일 미사용 |
| lint / test:environment / ZIP 포함 선택 API / 운영 테스트 사전 조건 | 각각 1 | PowerShell 주석 검사 차단 / 6 pass·1 fail / 35 pass·1 fail(해제 스크립트 차단) / 격리 DB 미지정 |

현재 PowerShell 정책은 Restricted다. npm.ps1 실행 차단 때 셸 래퍼의 종료 0은 npm 성공으로 취급하지 않았다. 정책을 바꾸지 않고 기존 npm JS 진입점으로 실제 실패 코드를 확인했다. DockSlate 해시만 해결하면 전체 검증이 통과한다고 주장하지 않는다. 기존 브라우저·운영 안정성·백업 성공 기록은 유지한다.

원본 수정·Git Push·배포·기존 데이터/백업 삭제·백업 확장은 수행하지 않았다. 원본 소유자 계정의 Git 상태 검사와 원본 적용 후 실제 연동 회귀는 별도 작업으로 남긴다.

## BoilerOps 원본 연동 전 최종 검사 — 2026-11-27

[22번 결과](22-original-preflight.md)에 소유권·작업 트리 조회·원본 패치 검사·15개 변경 파일·테스트 범위·실패 분류를 기록했다. 원본 폴더와 .git 소유자는 user(SID 끝자리 1001), 실행 계정은 CodexSandboxOffline(1004)로 다르다. Git 실행 전 네 파일의 크기·고정 SHA-256·유효한 Authenticode 서명을 재검증했다. 소유권·ACL·Git 신뢰·실행 정책은 변경하지 않았다.

| 실제 원본 검사 | 종료 코드 | 결과 |
|---|---:|---|
| `git -C <원본> status --porcelain=v1 --untracked-files=all` | 128 | dubious ownership. 기존 변경·스테이징·미추적 파일 전체 확인 불가 |
| `git -C <원본> apply --check <v3.patch>` | 0 | 확정 15개 파일 패치의 원본 작업 파일 적용 검사 통과. 실제 적용 없음 |
| `node .local/check-original-22.mjs` | 1 | status 실패를 유지한 종합 도구 종료. apply 검사는 별도로 0임을 기록 |
| 변경 전 파일·경로·원본 보존 대조 | 검사 도구에 포함 | 수정 8개 해시 일치·추가 7개 경로 충돌 없음·원본 공개 231개 기준 해시 일치·Git 주요 메타데이터 전후 불변 |

격리 적용본 인증 5개 그룹·기존 보안 70개·타입/빌드, Hub 선택 API 31개는 21번 과거 통과 결과로 유지한다. 이번 원본 기능 테스트로 표시하거나 반복하지 않았다. 전체 npm test의 직접 중단은 PowerShell 검사 실행 차단이며 DockSlate/Chrome 리소스 불일치는 별도 환경 제약, 운영 테스트 DB 미지정은 테스트 설정 문제로 분류했다. 실제 프로젝트 기능 코드 결함으로 확정한 원인은 없지만 전체 미통과이므로 결함이 없다고 단정하지 않는다.

원본 `git apply --check` 통과를 확인하고 작업을 종료한다. 원본 작업 트리 전체 확인과 전체 테스트 통과는 미완료다. 실제 적용·Git Push·배포·기존 변경 삭제·백업 확장은 수행하지 않았으며 실제 적용에는 별도의 명시적 지시가 필요하다.


## 그림으로 보는 Feedback Hub — 2026-12-02

[소개 HTML](../overview.html)을 추가했다. 화면 예시, 제보부터 개발 전달까지 네 단계, API 연결 구조, 역할별 권한과 제보 상태 흐름을 담았다. README와 [검증 결과 목록](README.md)에서 열 수 있다.

| 검사 | 결과 |
|---|---|
| `git apply --check --no-index` 문서 정리 패치 | 종료 0 |
| `git apply --no-index` 문서 정리 패치 | 종료 128. 루트 README는 반영됐고 `13-release-readiness.md`, `21-boiler-ops-apply.md`는 쓰기 접근 거부. 두 파일의 기존 SHA-256 일치 확인 |
| `git apply --no-index --include=docs/results/README.md` | 종료 0. 결과 목록 추가 |
| Playwright 로컬 HTTP 미리보기 | 320·390·768·1440px에서 단계 버튼과 Enter 키 동작, 선택 표시와 해당 패널 노출, 가로 넘침 없음 확인. 콘솔 오류·외부 요청 0건 |
| Playwright 모바일 링크 | 사용 흐름·구성 및 권한·맨 위로 이동 통과. 데스크톱과 모바일 화면을 캡처해 확인 |
| PowerShell 로컬 링크 및 파일 해시 대조 | 종료 0. README와 결과 목록의 링크 56개 확인. BoilerOps 연동 v3 패치 유지 |

Playwright의 파일 URL 탐색은 도구 제한으로 차단돼 미리보기는 loopback HTTP에서 검사했다. 검증 범위는 소개 HTML과 문서 링크다. 기존 Hub 기능·전체 테스트·BoilerOps 원본 검사는 재실행하지 않았다.



### 소개 HTML 시각 디자인 재정리

`docs/overview.html`을 아이보리 `#f7f4eb`, 먹색 `#24231f`, 적갈색 `#923b2b`의 세 색으로 정리했다. 세로쓰기 명조 제목과 비대칭 격자를 적용하고, 단계와 기능 영역은 여백과 선으로 나눴다. 단계 번호와 화면 예시 숫자에 `tabular-nums`를 적용했다.

- PowerShell의 `Get-FileHash`와 CSS·HTML 검사 종료 0. 색상 세 개와 외부 URL·그라데이션·그림자·둥근 카드 스타일 없음 확인.
- Playwright 로컬 미리보기에서 320·390·768·1024·1440px의 세로쓰기·숫자 설정과 전체 단계 전환 20회, 모바일 내부 링크 3개를 확인했다. 가로 넘침, 콘솔 오류, 추가 네트워크 요청은 없었다. 1440px와 390px 화면을 캡처했다.
- 검사는 소개 HTML에 한정했다. Hub 기능과 전체 테스트는 재실행하지 않았다.



### 2026-12-04 요청 제한 성능·불변 조건 점검

활성 키 1,024개에서 기존 키의 허용 경로가 격리 미세 측정에서 114.52배 개선됐다. 원본 코드 쓰기 권한 오류로 패치를 격리 검증했으며 타입 검사와 선택 테스트 8개가 통과했다. 전체 npm test는 PowerShell 실행 차단으로 종료 1이다. 

[성능 측정·속성 테스트·불변 조건 점검 기록](23-performance-and-invariants.md).


### 2026-12-05 작업 공간 쓰기 권한 복구

`Get-Acl`과 Windows 현재 토큰 조회를 대조한 결과, 작업 공간 루트와 결과 문서에는 현재 Codex 세션에 해당하는 NTFS 수정 권한이 있었고 일부 소스 파일, `tests`, `.local`에는 해당 상속 항목이 누락돼 있었다. 실패 경로에서 쓰기 열기 또는 새 파일 생성은 `0x80070005`를 반환했다. 파일에 읽기 전용 속성이 없음을 확인했다.

`icacls <경로> /inheritance:e`로 허용된 작업 공간의 해당 경로만 재상속했다. 소스·테스트 범위의 최초 파일 1개를 복구한 후 디렉터리 16개와 파일 93개를 대조했다. 누락된 71개 항목을 추가 복구해 해당 범위의 누락은 0개다. 파일 SHA-256과 대상의 소유자·명시 권한이 복구 전후 일치했다. `.local` 디렉터리도 별도로 상속을 복구했다.

최종 확인 종료 코드 0. 소스·테스트·스크립트 기존 파일 6개의 쓰기 모드 열기와 `apps/api/src`, `tests`, `.local`, `docs/results`에서 임시 파일 1바이트 쓰기·읽기 왕복이 통과했다. 이 검증은 파일 접근 권한에 한정하며 이전 성능 패치의 적용 및 앱 E2E는 미실행 상태다.


### 2026-12-05 인터랙티브 아키텍처 지도

Floorplan 지도로 구성 31개, 파일 97개, 서버 요청 경로 24개를 한국어로 정리했다. 스캔과 빌드는 종료 0이다. Playwright에서 투어, 업무 흐름, 파일·요청 검색과 모바일 배치를 확인했다. [실행 기록](24-floorplan.md).

### 2026-12-06 수정·배포 검증 자동화

Hub 검증, BoilerOps 사전 검사, 배포 후보 대조, 반영 후 스모크 점검을 스크립트로 묶고 `AGENTS.md`에 실행 순서를 추가했다. 격리 사본과 로컬 테스트 서버의 자동화 재현은 종료 0이다. 현재 전체 Hub 검증은 DockSlate·Chrome 고정 리소스와 격리 DB 사전 조건에서 종료 1이다. 원본 적용·배포 검증은 미실행이다. [명령·변경 파일·재현 결과](25-workflow-automation.md).

### 2026-12-08 프로젝트 통합 관리 확장

프로젝트 통합 대시보드, 개발 세션 수집 REST, 네이티브 피드백을 추가했다. 격리 PostgreSQL 마이그레이션, 네 패키지 타입·빌드, 실제 Chrome·Codex·Rust 확장 E2E는 종료 0이다. 기존 회귀는 63개 중 58개 통과이며 PowerShell 실행 제한으로 ZIP 관련 묶음은 종료 1이다. 생성된 ZIP의 독립적인 표준 검사 5건은 종료 0이다. 루트 README는 Windows 쓰기 권한 오류가 있어 사용 방법을 연결 문서에 기록했다. [변경 파일·명령·재현 결과](26-project-integration.md).

## 2026-12-13 아키텍처 설명 HTML

- 변경 파일은 `docs/architecture/index.html`이다. 웹·프로그램 제보, Codex 연결, 프로젝트 등록 흐름과 서버 역할, 설계 단계의 변경점 네 가지를 담았다.
- PowerShell에서 `Get-Content -Raw -Encoding UTF8 docs/architecture/index.html`로 읽어 `[xml]` 파싱, `SelectNodes`와 `SelectSingleNode`로 선택 항목·레이블·표시 규칙 4쌍 및 링크 5개를 대조했다. `Test-Path`로 대상 파일을 확인하고 외부 참조·표기를 검사했다. 종료 코드 0.
- `Get-FileHash -LiteralPath 'C:\Program Files\Google\Chrome\Application\chrome.exe'` 실행 성공. `Select-String -Path docs/results/26-project-integration-resources.json -Pattern <측정한 SHA-256> -Quiet` 종료 코드 0, 검색 결과 False. 등록된 해시와 일치하지 않아 브라우저 실행, 화면 배치 및 실제 클릭 검증은 미실행.

## 2026-12-13 API 모듈 분리

프로젝트 조회, 피드백 접근, 파일 저장, 알림 기록을 분리하고 화면 밖으로 밀린 알림 메뉴를 수정했다. Node 26 보조 환경에서 격리 빌드·프로젝트 동시 수정·브라우저 업무 흐름을 확인했다. `node scripts/workflow.mjs verify` 종료 1. 고정 도구·브라우저 해시, 격리 복원 DB 설정, 원본 dist 쓰기 권한 및 PowerShell 검사 제약이 남았다. 대체 ZIP 검사 묶음 17/18, 종료 1. [명령·변경 파일·검증 한계](27-api-architecture.md)

## 2026-12-14 반복 검증 자동화

[명령 10개와 사용 순서](28-workflow-shortcuts.md)를 추가했다. 변경 파일은 AGENTS.md, package.json, scripts/workflow.mjs, scripts/workflow-hub.mjs, scripts/workflow-local.mjs, scripts/workflow-review.mjs, tests/workflow-cli.e2e.test.mjs, 이 문서와 28번 문서다. 의존성, DB 구조, 기존 파일과 검증 기준 해시는 유지했다. 임시 클러스터와 CLI 검사 사본은 종료 후 정리했다.

27번 기록의 Node 26.15.0 해시를 대조한 보조 환경에서 실행했다. pnpm.exe 서명 조회가 접근 거부되어 pnpm 별칭은 직접 실행하지 않았다. 아래 하위 명령의 공통 접두사는 `node scripts/workflow.mjs`다.

| 명령 | 종료 | 실제 확인 |
|---|---:|---|
| `context --start`, `context`, `verify:changed --plan`, `verify:retry --plan` | 0 | 기준 저장·변경 요약 및 검사 목록 확인 |
| `node --test tests/workflow-cli.e2e.test.mjs` | 0 | 1/1. CSS 범위 선택, 잘못된 링크 실패·진단·수정·재검증, 보고서, 3회 실패 후 중단, 경로 거부·선택 정리. .local/workflow/cli-e2e-20261214.txt |
| `env:test`, `dev:check --start` | 0 | 초기 모듈 검사에서 문자열 구문 오류 및 API 설정 누락으로 각각 종료 1. 수정 후 패키지 6,390개·PG 1,535개 대조, 001~005, 권한 검사, 격리 API 건강 응답과 Admin 제목 확인. 브라우저 로그인 검사는 미실행 |
| `doctor`, `dev:check` | 1 | 최종 진단 3건 통과·6건 실패. Chrome 159 버전 조회, DB 포트 연결 및 API 출력 파일 열기 성공. Node 24 요구 불일치, 아래 선행 조건 3건과 기본 API·Admin 연결 거부 |
| `integrity`, `verify`, `diagnose --verify` | 1 | node.exe·docker.exe 불일치 및 브라우저 목록 271건 오류. 전체 검증은 격리 복원 DB 설정도 누락되어 3건 실패·31건 미실행. .local/workflow/verify-2026-12-13T13-18-58.359Z-e03546a0-46b0-4f01-97c0-30dfcd08060c.json |
| `report --verify`, `clean:temp` | 0 | .local/workflow/report-bb795050-916c-422c-b0ea-41abb5c04e5e.md 생성, 정리 가능 폴더 0개 |
| `node scripts/verify-scaffold.mjs`, `node scripts/check-comments.mjs` | 0, 1 | 구조 27개 확인. PowerShell 실행 정책으로 comment-tokens.ps1 차단. 정책 변경 없음 |

## 2026-12-14 PostgreSQL 도구 재사용

AGENTS.md, scripts/workflow-local.mjs, CHATGPT_HANDOFF.md, 28-workflow-shortcuts.md와 이 기록을 갱신했다. 일반 테스트는 전용 DB와 롤백을 우선한다. 격리 실행은 도구만 공유하고 새 데이터 디렉터리와 계정을 유지한다. 기존 컨테이너·DB·볼륨과 해시 기준은 변경하지 않았다.

- `node scripts/workflow.mjs dev:check --start` 종료 1 → 1 → 0. 처음에는 압축 내 목록 외 37개 파일로 검증이 중단됐다. 고정 목록만 추출한 뒤 목록에 없는 pg_isready.exe 호출 때문에 준비 확인이 만료됐다. 검증된 pg 드라이버의 인증 접속과 SELECT 1로 변경했다.
- 최종 기록 `.local/workflow/dev-check-2026-12-14T10-34-35.643Z-d21852da-1063-4308-b9c6-c4a2c607741c.json`. 캐시 1,535개 재검증, 준비 1,998ms, 도구 추출 0바이트, 001~005 및 역할 검사와 API·Admin 응답 통과. 재사용 시 목록 합계 135,254,178바이트의 추출을 생략했다. 서버 포함 격리 단계는 이전 29,166ms, 이번 22,559ms였다. 각 1회이며 수정 후 최초 추출부터 전체 성공한 비교 실행은 없다. 물리 쓰기량·SSD 수명·전체 테스트 속도 개선율은 미측정이다.
- `node --test tests/workflow-cli.e2e.test.mjs` 1/1, `node scripts/check-source-language.mjs` 258개, `node scripts/workflow.mjs clean:temp` 정리 대상 0개, 각각 종료 0. `node scripts/workflow.mjs verify` 종료 1. 도구·브라우저 무결성과 격리 복원 DB 설정 3건 실패, 31건 미실행.

## 2026-12-14 Docker 저장 공간 조사

검증된 CLI로 `system df` 조회 시 격리 계정 연결 거부 1, 승인된 사용자 환경에서 요약·상세 조회 0. [실측과 18 통합 계획](29-docker-storage.md)을 작성하고 CHATGPT_HANDOFF.md에 연결했다. 이미지·볼륨·캐시·컨테이너 변경 없음. 이전과 롤백은 미실행이다.

## 2026-12-14 Docker 정리와 18 후보 복원

[후속 검증 내역](29-docker-storage.md#후속-작업). 사용자 승인 후 미사용 빌드 캐시 정리 종료 0, 2.324 GB 회수 보고. 다른 프로젝트 컨테이너 및 볼륨 보존. docker-compose.pg18.yml과 docs/results/29-pg-container-tools.json 추가, scripts/backup.mjs와 29번 문서·인수인계 갱신. 백업 테스트 3/3 종료 0. 17 전환용 덤프·18 복원·16개 테이블 비교·005·컨테이너 내부 앱 로그인 성공. Windows TCP 연결 거부로 호스트 백업과 전체 회귀·기본 DB 전환 미완료. 테스트 사본과 빈 실패 폴더·임시 스크립트는 정리하고 .local/backups/pg18-source-20261214와 양쪽 DB는 보존했다.

## 2026-12-15~18 PostgreSQL 18 전환 및 백업 경로 검증

[데이터 대조, 검증 명령과 증거](29-docker-storage.md#2026-12-15-로컬-기본-db-전환). 기본 포트 55433, 18.6 정상, 17 연결 0건 확인 후 중지·보존. 12월 15일 18 복원본에서 API·Chrome 57/57, 실제 앱 로그인과 로그아웃·세션 재사용 거부 확인. 12월 18일 Windows 관리 파이프가 없어 WSL 소켓 연결 지원 추가. 새 로컬 백업을 별도 DB에 복원하고 테이블 17개와 스키마 일치 확인, 종료 0. 첨부 0건.

변경 파일은 .env(로컬 전용), .env.example, docker-compose.yml, docker-compose.pg18.yml, scripts/workflow-hub.mjs, scripts/backup.mjs, AGENTS.md, .project/plan.md, README.md, docs/security/backups.md, CHATGPT_HANDOFF.md, 01·29번 기록이다. 테스트 전용 storage-test 2개, zip-check 1개, backup-unit 3개, backup-cli-test 1개를 정리했다. 실제 백업·복원 기록은 유지했다.

- `node --test tests/backup.test.mjs` 3/3, `node scripts/verify-scaffold.mjs` 필수 27개, 각각 종료 0. `node scripts/check-comments.mjs` 격리 계정에서 종료 1, 사용자 환경에서 정책 변경 없이 종료 0, 기존 13개·신규 0개.
- `node scripts/workflow.mjs verify`와 `diagnose --verify` 종료 1. 도구 해시 2개, 브라우저 목록 271건, OPERATIONAL_TEST_DATABASE 미지정으로 3단계 실패·31단계 미실행. `report --verify` 종료 0. `.local/workflow/report-8bc27fc6-5e17-4efb-880e-0c102b661f0a.md`와 `.local/workflow/report-da3e7846-ae70-46ae-908f-16809dd4ff27.md`에 각각 15일·18일 결과 보존. Node 26.15.0 보조 검증이며 Node 24 전체 회귀와 실제 운영 롤백은 미확인이다.

## 2026-12-19 Node 26.15.1 전체 검증

`node scripts/workflow.mjs verify` 종료 0, 34단계 통과·실패 0·미실행 0. 빌드·타입·인증·API·운영 안정성·실제 Chrome Widget/E2E·ZIP·PowerShell 검사 통과. `node node_modules/tsx/dist/cli.mjs --test tests/database-permissions.test.ts` 별도 5/5 통과, 종료 0. `report --verify`와 `clean:temp` 종료 0. 전체 검증에 Codex·Rust 별도 연동과 운영 배포·롤백은 포함되지 않는다.

[환경 변경과 재현 방법](30-node26-verification.md) · [17 이미지 회수와 볼륨 보존](29-docker-storage.md). 격리 DB의 임시 권한 회수 종료 0, public 잔여 열 권한 0건. DB와 연결된 테스트 증거는 보존하고 이번 실행의 임시 테스트 폴더 24개를 정리했다.

## 2026-12-19 검증 및 Git 명령 통합

[31번 기록](31-workflow-ops.md)에 실행 순서, 실패·재실행과 근거를 남겼다. preflight, verify:full 34/34 및 DB 권한 검사·회수, clean:session, git:check, 로컬 Git 게시 E2E가 종료 0이다. 실제 원격 게시는 수행하지 않았다.

변경 파일은 AGENTS.md, package.json, pnpm-workspace.yaml, .env.example, 로컬 .env의 전용 DB 이름, scripts의 workflow-ops·workflow-git·workflow·workflow-local·backup·docker-connection, tests의 workflow-ops.e2e·backup·comment-policy·external-resources·helpers/archive·helpers/isolated-api, 결과 01·31번이다.

## 2026-12-20 · README 실행 경로 확인

- README.md의 상세 검사 목록을 문서 링크로 정리하고 docs/feedback-flow.svg에 접수·처리 예시를 추가했다. 로컬 링크 13개와 SVG XML 파싱, pnpm context, pnpm --filter @feedback-hub/api db:check 종료 0.
- pnpm --parallel 옵션 위치 오류 2. run 뒤로 옮겨 두 앱 선택 확인. 도움말 실행은 감시 프로세스 종료로 1. 병렬 개발 서버 실행 2회 종료 1. 두 번째 실행에서 Vite 의존성 최적화 중 파일 읽기 실패 확인. 근본 원인 미확정.
- README의 API dev와 Admin preview를 별도 실행했다. 기존 빌드로 /api/health와 관리 화면 루트 HTTP 200, 두 포트 종료 확인, 검사 종료 0. 신규 설치·재빌드·브라우저 회귀는 이번 문서 변경에서 재실행하지 않았다.

## 2026-12-20 · 후속 작업 인수인계

- [CHATGPT_HANDOFF.md](../../CHATGPT_HANDOFF.md)에 Admin 개발 서버 오류 분리, 실제 Codex·Rust 재검증, BoilerOps 원본 적용 전 확인 사항과 완료 기준을 정리했다. 변경 파일은 인수인계 문서와 이 기록이다.
- `pnpm context --start`는 샌드박스 접근 거부로 종료 1, 사용자 환경 재실행은 종료 0이었다. 시작 시 변경 0건, main 기준 커밋 40a52b5. `pnpm preflight` 종료 0, 무결성 2/2 및 Node 26.15.1·Docker·Chrome·PostgreSQL 18·Git 확인.
- Admin 개발 서버 오류 재현·수정, 실제 Codex·Rust 별도 E2E, BoilerOps 원본 적용, 운영 배포·롤백은 이번 문서 작업에서 미실행이다.
- `pnpm verify:changed` 문서 링크·표기·구조 3/3, `pnpm report --verify`, `pnpm clean:temp` 모두 종료 0. 정리 가능 0건.
- `pnpm verify:full` 종료 0. 주석 검사·빌드·타입·Widget·E2E 포함 34단계 통과, 실패·미실행 0건. 별도 DB 권한 검사와 임시 권한 회수 성공. 로컬 증거는 `.local/workflow/verify-2026-12-19T18-30-20.984Z-da4d315e-3915-49c4-9b40-680ff6778259.json` 및 `.local/workflow/report-4e5d2a59-2408-49bb-8c73-ac48a583c479.md`에 보존했다.
- `.local/workflow/session-5ac4e507-f21f-4ea2-ab2d-feff5ae6b0aa.json`에서 verified·permissions·revoked 모두 true 확인. `pnpm clean:session` 목록 조회와 `pnpm clean:session 5ac4e507-f21f-4ea2-ab2d-feff5ae6b0aa` 각각 종료 0. 이번 실행의 임시 폴더만 정리했다.

2026-12-21 · [관리 화면과 Pages 체험 보드 검사](32-board-pages.md) · 전체 회귀 34/34, DB 권한 회수 및 이번 세션 정리 종료 0.
- git diff --cached --check, pnpm git:check, pnpm git:publish 종료 0. 원격 main 93fb236da2d504c6da0c278b2e5ff8fd9cea0d61 대조 완료. 로컬 API·Admin HTTP 200. 공개 Pages 루트 200, index.html·board.css·overview.html SHA-256 일치. 공개 Chrome 체험 보드 4개 너비와 필터·상세·빈 결과·사용 흐름 이동 검사 종료 0.

## 2026-12-21 · 상태별 보드와 목록 전환

- README.md와 docs/board-preview.png에 예시 보드와 처리 사례를 추가했다. apps/admin/src/FeedbackBoard.tsx, docs/board.css, docs/index.html, docs/overview.html에 프로젝트 탐색과 보기 전환, 상태별 열, 상세 닫기, 반응형 화면을 적용했다. 보드 열은 현재 페이지 기준이며 기존 상태 변경 양식을 유지한다.
- pnpm context --start, pnpm preflight, pnpm --filter @feedback-hub/admin build, 변경 대상 git diff --check 종료 0. 빌드 JS 529.23 kB 크기 경고. README 로컬 링크 10개 확인.
- Chrome Playwright로 예시 보드 8건·4열, 목록 전환, 프로젝트 선택, 검색·상세·닫기와 소개 화면 확인. 최초 검사에서 실제 관리 화면 프로젝트 링크 중복으로 종료 1. 중복을 제거한 뒤 로그인·보기 전환·작성 양식·필터 초기화·프로젝트·로그아웃 검사 종료 0. 320·390·768·1280px 문서 가로 넘침 없음.
- pnpm verify:full 종료 0, 34/34 통과, DB 권한 검사·회수 완료. pnpm clean:session 4bd96af4-bdba-44dc-8102-1beaf21fcbeb 종료 0. .local/workflow/report-0f8fe457-9043-4a70-967a-2589865434bf.md 보존. API와 Admin 재확인 HTTP 200. 기존 로컬 Vite 설정 변경이 있는 환경에서 검사했다.

## 2026-12-21 · 검색 도구와 프리텐다드

- apps/admin/src/FeedbackBoard.tsx, docs/board.css, docs/index.html, docs/overview.html과 docs/board-preview.png를 갱신했다. 검색 버튼을 입력칸에 통합하고 결과 수를 제목으로 옮겼다. 빈 보드에는 상태 열과 첫 작성 버튼을 표시한다.
- docs/fonts, .gitattributes, packages/widget/src/index.ts와 capture.ts에 [글꼴과 라이선스](33-pretendard.md)를 반영했다. 외부 호스트별 위젯 폰트 렌더링은 미검증이다.
- pnpm --filter @feedback-hub/admin build 종료 0. JS 530.54 kB 경고, 글꼴 약 2.06 MB. 저장 파일과 빌드 폰트 SHA-256 일치. Chrome Playwright 및 CDP 검사 종료 0. 체험·소개·관리·작성·프로젝트 화면에서 Pretendard 로드와 제목 렌더링 확인. 320, 390, 768, 821, 1024, 1280px에서 가로 넘침 및 필터 40px 높이 검사, 821px 이상 필터 상단 정렬 확인.
- pnpm verify:full 종료 0, 34/34 통과. DB 권한 검사 및 회수 성공. pnpm clean:session 88ce4841-4f69-420a-ad48-1ea5eefd0062 종료 0. .local/workflow/report-6741422b-f503-4fda-8ac7-99cf8439523c.md 보존. 재시작한 Admin과 API HTTP 200.

## 2026-12-23 연결 복구와 인증 및 구성원 관리

- [변경 파일, 실패와 재실행, 브라우저 검사, 잔여 항목](36-reliability.md)
- pnpm verify:full 최종 종료 0. 34단계 통과, DB 권한 검사와 임시 권한 회수 확인. 이후 오류 관찰 방식만 변경한 recovery.e2e.test.ts 2건과 테스트 타입 검사 종료 0.
- 개발 DB의 pnpm --filter @feedback-hub/api db:migrate 종료 0. 006만 적용했고 구성원과 자격 증명 직접 INSERT 차단을 확인했다.
- 실제 호스트 프록시 설정과 스크린리더 음성 검증은 남아 있다. 운영 배포 및 Git 푸시는 하지 않았다.

## 2026-12-23 구성원 화면, 프록시와 접근성 후속 검증

- [검증 범위와 재현 방법](36-reliability.md). 구성원 추가가 두 번 렌더링되는 문제를 수정했다. 격리 Chrome에서 계정 연결과 신규 가입 후 권한을 확인했다. Vite 후보의 IP 분리 검사는 통과했다. 원본 호스트 적용과 실제 스크린리더 낭독은 확인하지 않았다.
- 첫 전체 실행은 세션 연결 중단으로 종료 코드를 확인하지 못했다. 격리 DB 유휴 상태와 잠금 확인 후 기존 회수 절차로 임시 권한 제거를 검증했다. pnpm verify:full 재실행 종료 0, 34/34 통과. report-9fdfe10c-5fe9-4e1f-9ef3-3e4b67e7b19f.md 보존.
- pnpm git:check 첫 검사 종료 1. 빈 설정 옆 변수명, 코드 참조와 예시 문자열이 패턴에 걸렸다. 설정 순서와 변수 참조를 정리하고 테스트 입력을 무작위로 생성했다. 검사 규칙은 유지했다. 원본 글꼴 라이선스 22행 공백은 해시 보존을 위해 유지했다.
- 최종 pnpm verify:full 종료 0, 34단계 통과, 실패와 미실행 0, DB 권한 검사와 회수 확인. .local/workflow/report-69dc0792-cd33-4be9-929a-1be2a250dcac.md 보존. 완료한 두 세션 모두 pnpm clean:session으로 정리했다.

## 2026-12-23 BoilerOps Agent 실사용 연동 준비

로컬 Hub에는 `boiler-ops-agent`가 등록돼 있다. 실행 계정의 읽기 전용 트랜잭션에서 활성 issuer·audience·환경 변수 이름 매핑과 관리자 소속을 확인했다. 5173 출처도 허용돼 있다. **BoilerOps 원본 반영과 실사용 접수는 보류 상태다.** 원본 의존성·잠금 파일 수정과 두 서버의 연동 전용 비밀값 확인 및 누락분 설정에 명시적 승인이 필요하다. 원본과 실제 설정, 기존 컨테이너·볼륨은 그대로 두었다. Git 커밋·푸시·배포는 하지 않았다.

### 반영 후보와 확인 범위

- 이 기록과 [v4 통합 패치](boiler-ops-feedback-integration-v4.patch), [15개 경로의 변경 전후 SHA-256 및 SDK SRI](37-boiler-ops-manifest.json)를 추가했다. 원본은 `D:\01_Programming\04_AI\01_Agent\boiler-ops-agent`, HEAD는 `36186b58e965cff0bae0e8cbb6191433bcba2cc0`이다. v4는 깨끗한 원본에 단독으로 적용하는 후보이다. v3 및 후속 프록시 패치와 중복 적용하지 않는다.
- v3의 FastAPI 세션 검증과 5분 이내 JWT, React 위젯, PyJWT 2.15.1과 uv.lock, 검증 스크립트를 유지했다. [프록시 변경](36-reliability.md)과 현재 SDK `widget-32086d354aba.iife.js`를 합쳤다. 서버 전용 프록시 키를 생략하면 루프백 IP 제한을 공유한다. [기존 PyJWT 출처와 해시](boiler-ops-pyjwt-resource.json)를 보존했다. 패치에는 실제 비밀값이 없다.
- `pnpm context --start`는 샌드박스 접근 거부로 종료 1 후 승인된 재실행에서 종료 0, `pnpm preflight` 종료 0. `pnpm doctor`는 pnpm 자체 진단을 실행했다. `node scripts/workflow-ops.mjs doctor`는 잘못된 진입점이었다. 프로젝트 명령 `node scripts/workflow.mjs doctor`는 초기 서버 미가동과 테스트 DB 대상 미전달로 종료 1이었다.
- `node scripts/workflow.mjs boilerops <원본> packages/widget/dist/widget.iife.js`는 이전 v3 고정 SDK와 달라 종료 1. v3의 기록된 SDK로 동일 검사를 실행해 종료 0, 6/6 통과했다. 기존 검사 기준은 변경하지 않았다. v4는 별도로 검증했다. `node .local/boiler37-package.mjs` 종료 0. 원본 변경 0건, 원본 `git apply --check`와 격리 사본 적용 후 15개 파일 해시 일치. 전역 Git ignore 읽기 경고가 있었으나 소유권 예외는 추가하지 않았다.
- `node .local/boiler37-prepare.mjs`에서 실행 리소스 8,161개를 재검증했다. 격리 사본의 후속 패치가 LF와 CRLF 차이로 처음 종료 1, 명령 단위로 줄바꿈을 맞춰 종료 0. Vite 설정이 이전 검증 해시와 일치했다. 격리본 `python -X utf8 scripts/check-feedback.py`, `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`, `node node_modules/vite/bin/vite.js build` 각각 종료 0.
- `node --import tsx --test .local/boiler37-http.e2e.ts` 종료 0, 1/1 통과. 임시 사용자와 프로젝트, FastAPI 격리 상태, Vite preview, Hub API, PostgreSQL 전용 DB의 롤백 트랜잭션을 사용했다. SDK SRI, 익명 차단, 로그인, 접수 201과 상세 200, 화면·버전 저장, Admin API 조회·배정·상태 변경, 공개 댓글·멘션과 요청자 알림, 재요청, ZIP 응답과 파일 서명, 증빙 저장, 로그아웃 후 프록시 재접수와 토큰 재발급 401을 확인했다. 로그아웃 검사는 호스트 프록시 경로에 한한다. 증거는 `.local/workflow/boiler37-8f54f14e-bfe2-4c50-82c0-5f86465deaf8.json`이다.

### 제한과 로컬 실행

- Chrome이 159.0.8154.110에서 .113으로 변경돼 267개 리소스를 대조할 수 없었다. `node scripts/workflow.mjs integrity`, `pnpm verify:changed`, `pnpm verify:full` 각각 종료 1. 동일 브라우저 검증 3회 실패로 추가 재시도는 중단했다. `pnpm diagnose --verify`는 변경 검사의 테스트 DB 대상 누락도 보고했다. 전체 검사에서는 격리 DB 대상 확인이 통과했다. 전체 2단계 통과, 1단계 실패, 31단계 미실행. 임시 권한 부여 전 중단. `pnpm report --verify`로 `.local/workflow/report-45df8446-4998-458a-a9a4-acfe0c5858ef.md`를 남겼다. `pnpm clean:session` 목록 확인 후 `pnpm clean:session b25e4af0-e665-4c7f-ab18-98ba83101430` 종료 0. `node scripts/workflow.mjs clean:temp` 정리 가능 0건. `node scripts/check-comments.mjs`는 PowerShell 실행 제한 후 승인된 재실행 종료 0, 신규 주석 0개.
- 새 Chrome의 무결성 검증과 실제 브라우저 E2E, 키보드·모바일·스크린리더, WebGL·그래프 캡처, 실제 호스트 로그인과 Kafka·AI·WebSocket 회귀는 미실행이다. 실제 사용자 데이터와 로그인 키는 사용하지 않았다.
- 기존 Hub 빌드 등 50개 파일을 해시 대조한 뒤 `pnpm --filter @feedback-hub/api start`와 `pnpm --filter @feedback-hub/admin preview --host 127.0.0.1 --port 5174 --strictPort`를 시작했다. `node scripts/workflow.mjs smoke http://127.0.0.1:4000` 종료 0, API 상태와 Admin 제목 검사 종료 0. [로컬 Admin](http://127.0.0.1:5174/)에서 확인할 수 있다.

## 2026-12-26 구조 정리, 부하 검증과 UI 재설계

### 변경

- API: `app.ts`를 조립만 맡기고 로그인·세션, 수정 기록, 오류 응답, 클라이언트 주소, 접수 맥락을 별도 모듈로 나눴다. Widget은 화면, 통신, 요소 선택, 멘션으로, Admin은 공용 부품(`ui.tsx`), 조회 훅(`useQuery.ts`), 화면별 파일로 나눴다. 댓글 정렬, 멘션, 날짜 표기는 `packages/contracts`를 함께 쓴다.
- 의존성: `dotenv`는 Node 내장 `parseEnv`와 `loadEnvFile`로, `concurrently`는 `pnpm --parallel`로 바꿨다. Admin의 `rrweb-snapshot` 직접 선언과 루트 `workspaces`, 호출되지 않던 `scripts/tests-not-implemented.mjs`를 지웠다. 잠긴 패키지는 254개에서 229개로 줄었고 추가와 무결성 값 변경은 없다.
- [새 패키지 기록](39-pnpm-resources.json)은 이전 기록의 해시와 일치한 파일만 옮겼다. pnpm이 로컬에서 만드는 `.bin` 실행 파일은 `generated`로 표시했다. [이전 기록](35-pnpm-resources.json)은 보존했다.
- UI 기준은 [DESIGN.md](../../DESIGN.md)에 정리했다. 공개 체험 보드도 같은 `docs/board.css`를 쓴다.

### 재현 후 고친 결함

| 결함 | 조치 |
|---|---|
| 형식이 깨진 URL과 유니코드 입력이 500이거나 그대로 저장됨 | 400으로 거부 |
| DB 연결 고갈이 500, 잠긴 행 대기가 20초 이상 지속 | 503 `DB_UNAVAILABLE`, 잠금 5초와 구문 15초 제한 |
| 포트 충돌 시 종료 코드 0 | 종료 코드 1 |
| 인수인계 ZIP 동시 24건에서 버퍼 1,000 MiB 증가 | 동시 2건으로 제한, 74 MiB |
| 새 화면 작성 중 발견: 초안을 지운 뒤 내부 메모 탭에서 공개 댓글로 등록됨 | 빈 초안은 현재 탭의 공개 범위를 따름 |
| 새 화면 작성 중 발견: 작성 창을 닫고 바로 다시 열면 지운 입력이 남음 | 열 때마다 입력을 새로 만듦 |

### 검증

- 변경 전 `pnpm verify:full` 종료 0, 34/34. 변경 후 첫 실행은 종료 1(통과 15, 실패 1, 미실행 20). 격리 사본에 `pnpm-workspace.yaml`이 빠져 `test:workflow-cli`가 실패했고 복사 목록을 고쳤다. 재실행 종료 0, 36/36, 미실행 0. `.local/workflow/report-af78abd5-6199-41dd-8f2a-932462b8260e.md`.
- `tests/stress.e2e.test.ts`: 전용 임시 DB, 동시 작업 48개, 피드백 20,000건, 5xx와 연결 누수 없음. `tests/interaction.e2e.test.ts`: 카드 끌기, 저장 실패 복구, 키보드 멘션, 작성 중 닫기, 820px와 320px 가로 넘침. `pnpm verify:full`은 `--expose-gc` 없이 돌므로 힙 증가 판정은 별도 실행에서만 한다.
- `pnpm dev`로 API와 Admin 동시 시작을 확인한 뒤 종료했다.
- 1440px와 320px 캡처를 두 차례 검수했다. 마지막 배치 수정은 캡처 검수 대신 위치 측정으로 확인했다.

### 미확인

- `tests/project-integration.e2e.test.ts`는 전용 DB 컨테이너와 Rust 실행 파일이 필요해 종료 1이다. 화면 선택자는 새 구조에 맞춰 고쳤으나 실행으로 확인하지 못했다.
- 스크린리더 실제 낭독, 200% 확대, 실제 한글 입력기 조합 중 Enter는 확인하지 못했다.
- [v4 통합 패치](boiler-ops-feedback-integration-v4.patch)는 이전 위젯 번들을 고정한다. 새 위젯을 BoilerOps에 넣으려면 SDK 해시와 SRI를 다시 만들어야 한다.
- 배포, 커밋, 푸시는 하지 않았다.

## 다른 프로젝트 연동 스킬 (2026-12-26)

- `skills/connect-feedback-hub`: 연동 절차와 서버 파일(Python, Node), 위젯 로더. `pnpm skill:install`로 다른 프로젝트에 설치한다.
- `pnpm project:connect`: 프로젝트, 연동 인증, 공유 비밀값을 한 번에 등록한다. 다시 실행해도 기존 값을 유지한다.
- 위젯에 CSS 변수 `--feedback-offset`을 추가해 호스트의 하단 고정 요소를 피한다.
- `tests/connect.e2e.test.ts`: 등록, 설치, 접수, 로그아웃, 사용자 분리, Hub 중단을 확인한다.
- `defect-relay` 사본에 적용해 접수, 캡처, 사용자 분리를 확인했고 기존 E2E 36개 항목이 통과했다. 이후 승인을 받아 원본에 적용하고 운영 Hub DB에 등록했다. 원본에서도 36개 항목이 통과했고 실제 Hub 목록 조회는 200이다.
- `boiler-ops-agent`(현재 위치 `04_AI/07_AX`)에는 v4 연동이 스테이징되어 있고 이전 위젯을 쓴다. 승인 후 위젯을 `7165e13c5746`으로 교체했고 타입 검사와 임시 폴더 빌드가 통과했다. 실제 화면은 확인하지 않았다.
- `pnpm verify:full`을 다시 실행해 37/37 통과 후 `94390c0`을 푸시했다. 비밀값 검사가 테스트의 고정 문자열을 의심해 임의 값으로 바꿨다.

## BoilerOps 실제 화면 확인 (2026-12-28)

- `npm start`는 AI 모델 무결성 검사에서 종료 1. 모델을 제외하고 Kafka, API, 화면, CSV 재생을 띄워 확인했다.
- 로그인, 접수 3건, 캡처 첨부, 화면 이름, 댓글, 재요청, 로그아웃 후 401, 사용자 분리를 확인했다. 마지막 자동 검사는 통과 5, 실패 2(재요청 단계와 상위 항목)였다. 실패는 접수 시각이 같아 다른 글을 고른 검사 오류였고, 실행 중인 화면과 API에서 재요청 상태와 대화 내용을 따로 확인했다.
- 남은 결함: 캡처에 숨은 글자가 겹쳐 그려짐, 기간 조회에서 버튼이 입력 일부를 가림.
- 실행한 서비스는 종료했고 실제 Hub DB에 시험 기록은 0건이다.

### 후속 수정 (2026-12-28)

- 캡처가 1px 이하로 숨긴 글자를 그리지 않는다. `tests/widget.test.ts`에 추가한 검사는 수정 전 코드에서 실패하고 수정 후 통과한다. `pnpm verify:full` 37/37, 종료 0.
- 새 위젯 `26fac42607a8`을 `defect-relay`(기존 E2E 36개 통과)와 `boiler-ops-agent`에 넣었다.
- BoilerOps 모델 검사를 고친 뒤 `scripts/check-resource-integrity.py` 종료 0. `scripts/start.mjs`로 전체를 시작해 접수, 캡처, AI 답변(26초)을 확인했고 종료 코드는 0이다.
- `boiler-ops-agent`는 `22edf5f`로 푸시했고 `defect-relay`는 원격이 없어 `b8c6ad5`로 로컬 커밋했다.

### 컴퓨팅 자원 절감 (2026-12-28)

- 루트 `.env`의 `NODE_ENV=development` 때문에 Admin이 개발용 React로 빌드되던 문제를 고쳤다. JS 551,844 → 280,513바이트. 새 검사 `tests/admin-build.test.mjs`는 수정 전 설정에서 실패하고 수정 후 통과한다.
- 의존성·브라우저 파일 해시를 4개씩 동시에 검사한다. `workflow.mjs integrity` 8.5~9.9초 → 4.0~4.2초(파일이 캐시된 상태). 변조, 크기 불일치, 누락 파일, 목록 변조는 임시 자료로 거부를 확인했다.
- 요청자의 `/feedback/:id` 요청에서 쓰지 않는 프로젝트 조회 1회를 없앴다. 응답 시간 변화는 측정하지 않았다.
- 부하 검사가 건너뛰던 힙 증가 확인을 항상 실행한다. 별도 측정에서 23.5 → 21.3 MiB였다.
- 네 변경을 합친 상태에서 `pnpm verify:full` 37/37, 종료 0, 185초. 전체 시간은 실행마다 차이가 커서 절감 근거로 쓰지 않는다.
- 저장량 합산은 피드백 약 2만 건에서 약 5ms라 마이그레이션을 추가하지 않았다. 부분 검증 범위, DB 검사 묶기, CLI 검사 복사본 축소는 `perf/` 브랜치에 보류했다.

### 두 앱의 피드백 전체 흐름 확인 (2026-12-29)

- defect-relay와 boiler-ops-agent에서 피드백을 1건씩 접수해 Hub 조회, 인수인계 ZIP 내려받기(200), 코드 수정, 공개 댓글, 「반영됨」 변경, 위젯의 답변 표시까지 확인했다.
- 코드는 ZIP을 받기 전에 고쳤다. AI가 ZIP만 읽고 해결하는 과정은 확인하지 않았다.
- `.env`의 `ADMIN_PW`는 최초 관리자 생성에만 쓰여, 값을 바꿔도 로그인 비밀번호가 바뀌지 않는다. 사용자 승인을 받아 로컬 DB의 관리자 계정 1개를 재설정했다. Hub에는 비밀번호 재설정 기능이 없다.
- `.env.example`을 묶음별로 정리하고 쓰지 않는 `VITE_FEEDBACK_PROJECT_KEY`를 뺐다. 설명은 `docs/local-start.md`에 적었다. 주석 검사, 구조 검사, `tests/backup.test.mjs` 3개가 통과했다. `pnpm verify:full`은 실행하지 않았다.

### 공개 전 보안 점검 (2027-01-02)

- 19개 항목을 코드와 대조했다. 인증, 프로젝트별 접근 차단, 입력 검증, 요청 제한, CORS 허용 목록, argon2id, 비공개 첨부와 용량 제한은 이미 있었다. Supabase, Stripe, 유료 AI API, 공개 회원가입, 디버그 라우트는 없다.
- `pnpm audit` 취약점 0건. Git 전체 이력에서 현재 `.env` 비밀값과 일반적인 키 형식을 찾지 못했다.
- API 전체 응답과 Admin에 보안 헤더를 추가했다. Admin 빌드에는 콘텐츠 보안 정책을 넣었다. HSTS는 `NODE_ENV=production`에서만 보낸다. Admin을 정적 호스팅할 때 `X-Frame-Options`와 HSTS는 호스팅 설정에서 따로 넣어야 한다.
- `007_admin_audit.sql`로 관리자 작업 기록을 추가하고 승인 후 로컬 Hub DB에 적용했다. API 실행 계정의 조회는 42501로 거부된다.
- `tests/stress.e2e.test.ts` 19개 통과(첫 실행은 환경 변수 누락으로 실패). 브라우저가 필요 없는 검사 15개 파일 통과.
- `pnpm verify:full` 세 번 실행. 첫 번째는 Chrome 구성요소가 `2026.12.28.0`으로 자동 업데이트돼 해시 검사에서, 두 번째는 `test:auth:remaining`이 콘텐츠 보안 정책이 막는 임의 포트로 직접 요청해 종료 1. 사용자 승인으로 `40-browser-159.0.8154.113.json`을 새 기준으로 기록하고(서명 확인, 기존 269개 동일, 38번 보존) 테스트 요청 주소를 실제 API 주소로 바꾼 뒤 37/37, 종료 0.
- 매일 백업은 사용자 결정으로 켜지 않는다. 수동 백업 1회는 검증까지 통과했다.

### Hub 컨테이너 추가 (2027-01-02)

- `hub` 컨테이너를 추가해 `feedback-hub18` 그룹 하나로 DB, API, 관리 화면을 켠다. 기존 DB 컨테이너는 사용자 요청으로 지우고 같은 볼륨으로 다시 만들었다.
- 시작 순서 3가지, 로그인, 첨부, 접속 범위, 비밀값 검사를 통과했다. `pnpm verify:full` 37/37, 종료 0. 빌드 실패 2회와 미확인 항목은 [Hub 컨테이너 기록](41-hub-container.md)에 적었다.
