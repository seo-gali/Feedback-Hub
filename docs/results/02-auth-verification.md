# 작업 2 추가 인증·권한 검증

> 완료. 기존 `01-implementation.md`의 성공 기록을 유지하며 실제 비밀값 대조 및 추가 API·브라우저 검사 통과를 확인했다. 피드백 업무 전체 E2E는 해당 기능 구현 후 수행한다.

## 현재 확인한 결과

| 명령 | 종료 코드 | 결과 |
|---|---:|---|
| `npm run test:client-secrets` | 0 | 2 tests, 2 pass. 원문·JSON 이스케이프·URL 인코딩·base64 감지와 누락 입력 거부 |
| `npm run check:client-secrets` | 0 | 현재 Admin·Widget 산출물 5개에서 실제 서버 비밀값 미검출. 값·스니펫 출력 없음 |
| `npm run test:auth:remaining` | 1 | PostgreSQL `127.0.0.1:55432` 연결이 ECONNREFUSED. API·브라우저 검증 시작 전 중단 |
| `node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2022 --esModuleInterop tests/auth-remaining.test.ts` | 0 | 추가 검증·격리 fixture 타입 검사 |
| 기록된 SHA-256과 DockSlate 진입점 재계산값 비교 | 0 | 일치 확인 후 읽기 전용 Docker 진단 실행 |
| `docker context show`, `docker info --format '{{.ServerVersion}}'`, `docker compose version` | 각각 125 | 이 명령 실행 계정에서 DockSlate CLI 접근 거부. 컨테이너 자체의 중지로 단정하지 않음 |

실제 값 대조에는 ADMIN_PW·DATABASE_URL·DB 접속 URL에서 파생한 비밀번호·POSTGRES_PASSWORD·FEEDBACK_INTEGRATION_SECRET_BOILEROPS를 사용했다. 원문 및 JSON/URL/base64 표현을 검사했고 결과에는 변수 이름과 판정만 남겼다. 알려진 값의 포함 검사이며 임의 암호화·분할·알 수 없는 유출 방식까지 검증한 보안 감사는 아니다.

## 변경 파일

- `scripts/check-client-secrets.mjs`, `tests/client-secrets.test.mjs`: 실제 비밀값을 출력하지 않는 산출물 대조와 가짜 값 단위 검사.
- `tests/helpers/isolated-api.ts`, `tests/auth-remaining.test.ts`: 실제 관리자와 다른 테스트 전용 세 계정·두 프로젝트를 트랜잭션으로 격리해 검사. 기존 성공 검사를 불필요하게 반복하지 않음.
- `apps/api/src/auth.ts`: DB 멤버십 기반 관리자 판정 함수. 아래 최종 추가 검사에서 판정을 검증했으며 실제 상태·담당자 변경 HTTP 검사는 작업 3에서 이어서 수행한다.
- `package.json`: 새 검증 명령만 추가. 의존성·버전·lock 변경 없음.
- `AGENTS.md`: 사용자 요청의 외부 리소스 해시 기록·실행/참조 전 재검증·불일치 중단·승인 경계 유지 규칙 추가.

기존 계정·비밀값·SQL 마이그레이션·인증 방식·DB 구조 변경 및 데이터 삭제 없음. 테스트 DB 연결 실패 뒤 pool을 종료하도록 fixture의 실패 정리도 보완했다.

## 외부 도구 무결성 기록

Docker 연결 진단 전에 현재 설치된 DockSlate 진입점의 SHA-256을 기록했다. 설치된 파일의 로컬 기준선이며 배포처의 독립된 서명·체크섬과 대조했다고 주장하지 않는다. 이후 실행 직전에 이 값과 재계산한 값을 비교한다. 원래의 도구 실행 권한과 기존 데이터 보호 경계는 유지한다.

| 항목 | 기록 |
|---|---|
| 출처 | 사용자 PC에 이미 설치된 DockSlate, 배포 프로젝트 `https://github.com/seo-gali/dockslate` |
| 버전 | 설치 파일 메타데이터 0.1.9 |
| 경로 | `D:\Program Files\DockSlate\bin\docker.exe` |
| 크기 | 320000 bytes (초기 315904 기록은 오류. 이후 해시 매니페스트 및 실제 파일 길이 확인으로 정정) |
| 알고리즘 | SHA-256 |
| 기대 해시 | `7F57284751503CCB11BE770D8F716F6C1BD60D8AD460959BC8BFFFE50614A932` |
| 수신 시점 | 이 작업 전에 설치됨. 당시 원본 다운로드 해시는 미기록 |

`Get-FileHash -Algorithm SHA256 -LiteralPath 'D:\Program Files\DockSlate\bin\docker.exe'`는 종료 코드 0이었다. 해시 기록과 일치만으로 원본 배포처의 진위나 추가 권한을 인정하지 않는다.

사용자는 Hub 컨테이너가 실행 중일 수 있다고 알렸다. 일반 사용자 Docker 출력은 아직 받지 못했으므로 현재 컨테이너 상태와 포트 게시 여부는 미확인이다. 이 계정의 연결 거부와 실제 엔진·컨테이너 상태를 구분한다.

이후 .NET TCP 재진단은 55432 CONNECTED를 확인했다. 4000·5174는 TIMEOUT이었고 활성 리스너 조회에는 55432만 있었다. 이전 개발 서버 실행 세션은 더 이상 존재하지 않았다. 컨테이너·볼륨을 재생성하거나 삭제하지 않고 연결 가능한 기존 DB로 검증을 재개한다.

## 외부 리소스 해시 규칙 적용

- `AGENTS.md`에 사용자가 요청한 해시 기록·실행/참조 전 비교·미검증/불일치 시 중단 규칙을 추가했다. 글로벌 설정·승인 정책은 변경하지 않았다.
- 기존 설치된 npm 외부 파일과 직접 사용하는 로컬 도구의 현재 SHA-256·크기를 `02-external-resource-hashes.json`에 기록했다. 작업 공간 자체 소스 링크 및 Vite 생성 캐시는 외부 설치 원본과 구분해 제외했다. 제외 항목은 매니페스트에 명시했다.
- npm 출처는 기존 설치의 `https://registry.npmjs.org/`, 패키지 integrity 기록은 기존 `node_modules/.package-lock.json`이다. 이를 새 root lock 파일 생성·버전 변경이나 원본 배포처 서명 재검증으로 해석하지 않는다.
- 매니페스트 파일 수: **6395개**, 크기: **1008493 bytes**.
- 매니페스트 SHA-256: `D616F32F268911741C89DF42A58667846880691025ACEF1BB55935CAFD09DE19`.
- `scripts/verify-external-resources.ps1`은 위 기대 해시로 매니페스트를 먼저 검증한 뒤 각 외부 파일의 크기·SHA-256을 비교한다. 불일치하면 중단하며 기준선을 자동 갱신하지 않는다.
- `& .\tests\external-resources.test.ps1`: 종료 코드 0. 정상 통과·테스트 파일 변조 거부·매니페스트 변조 거부 3개 자체 검사 통과. 생성한 검사용 파일은 `.local`에 보존하고 기존 파일은 변경·삭제하지 않았다.

기존 설치 파일의 로컬 기준선이므로 이 기록 이전의 변조 여부나 배포처 진위까지 인증하지 않는다. 의존성·도구 갱신이 필요하면 기존 승인 경계를 유지하고 별도의 새 버전 기록으로 남긴다.

## DB 복구 뒤 추가 검사와 브라우저 경로 수정

첫 재실행은 외부 파일 6395개 해시를 검증한 후 수행했다. API 하위 검사 4개는 통과했으나 브라우저는 지정한 Edge 실행 파일이 없어 launch 단계 AssertionError로 실패했다(명령 종료 코드 1, 총 6개 중 4 pass·2 fail: 상위 실패 포함). 없는 브라우저를 설치하거나 다운로드하지 않고 실제 설치된 Chrome을 사용하도록 검사 경로를 수정했다.

Google Chrome의 기존 설치 전체 파일을 별도 `02-browser-resource-hashes.json`에 기록했다. 출처 표기는 기존 로컬 설치 및 `https://www.google.com/chrome/`이며 원본 배포처의 독립 체크섬과 대조한 것은 아니다.

- 버전: **157.0.8103.79**.
- 실행 파일: `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- 기록 파일 수: **273개**, 매니페스트 크기: **52557 bytes**.
- 매니페스트 SHA-256: `521CAF7B772844921E001C661A33DDED7C9C5EEBD5B877292BC1AB776EF2C252`.

이 브라우저 기록과 npm/도구 기록의 기대 해시를 각각 먼저 확인하고 각 설치 파일을 대조한 다음 실행한다. 기존 기록을 덮어쓰지 않았다.

## 최종 추가 검증 결과

다음 두 무결성 명령을 순서대로 실행한 뒤 `npm run test:auth:remaining`을 실행했다.

```powershell
& .\scripts\verify-external-resources.ps1 -ManifestPath .\docs\results\02-external-resource-hashes.json -ExpectedManifestSha256 D616F32F268911741C89DF42A58667846880691025ACEF1BB55935CAFD09DE19
& .\scripts\verify-external-resources.ps1 -ManifestPath .\docs\results\02-browser-resource-hashes.json -ExpectedManifestSha256 521CAF7B772844921E001C661A33DDED7C9C5EEBD5B877292BC1AB776EF2C252
npm run test:auth:remaining
```

- npm/도구 파일 6395개 및 Chrome 파일 273개 대조 통과.
- `npm run test:auth:remaining`: **종료 코드 0, 6 tests, 6 pass, 0 fail, 0 skipped**.
- 비인증 보호 API 401, 로그아웃 후 저장해 둔 쿠키의 명시적 재사용 401 확인.
- 실제 DB의 admin/member 판정 및 입력 role 주장 무시 확인. 현재 멤버 목록은 설계대로 두 역할 모두 허용하며, 관리자 전용 쓰기 API의 HTTP 동작은 다음 작업 3에서 해당 가드를 연결해 검증한다.
- 세 테스트 계정·두 프로젝트의 목록 및 멤버 데이터 상호 격리 확인.
- 필수 JWT 클레임 누락·비정수/미래 시각 거부, 외부 신원이 기존 관리자와 연결돼 있어도 Bearer만으로 관리 권한 승격 거부.
- 실제 브라우저의 세 계정 로그인·역할·프로젝트 목록 격리·타 프로젝트 거부·JWT 서명/만료/프로젝트 거부·로그아웃 쿠키 재전송 차단 확인.

테스트 비밀번호·JWT 키는 무작위 `test-only` 자격 증명이며 실제 관리자 비밀번호·호스트 서명 키를 사용하지 않았다. 토큰·쿠키 값은 출력하지 않았다. 실제 사용자 비밀값은 산출물 포함 여부 검사에서만 프로그램 메모리로 사용했고 값·스니펫을 기록하지 않았다. 기존 성공한 인증 13개와 환경 6개 전체를 이번 범위에서 불필요하게 반복하지 않았다. 기존 계정·SQL·DB 구조·의존성 변경 및 데이터 삭제 없음.
