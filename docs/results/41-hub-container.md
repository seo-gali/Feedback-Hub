# Hub 컨테이너

2027-01-02 기준. DockSlate에서 `feedback-hub18` 그룹을 켜면 DB, API, 관리 화면이 함께 실행되도록 `hub` 컨테이너를 추가했다. 사용법은 [로컬 실행](../local-start.md)에 있다.

## 외부 파일

| 파일 | 출처 | 크기 | 해시 |
|---|---|---|---|
| `node:26.15.1-alpine3.25` | [Docker Hub 공식 이미지](https://hub.docker.com/_/node) | linux/amd64 압축 63,237,186바이트 | 목록 `sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33`, linux/amd64 `sha256:01355dab29982267565decbea1a3aa4a033dc5ab3452ad4df1fe412562b4bbbf` |
| `exe.linux-x64-musl-12.26.0.tgz` | [npm 저장소](https://registry.npmjs.org/@pnpm/exe.linux-x64-musl/-/exe.linux-x64-musl-12.26.0.tgz) | 압축 해제 61,363,805바이트 | `sha512-erYpcj7GU3NU7++XkszdcCmYSXfED7GqyNJB5Rsfy1vdkO3r82GnAbATibVNITHeLIeJWqcw2Ayf3G2QEiTJKg==` |

기본 이미지는 목록 해시로 고정했다. pnpm은 `Dockerfile`에서 npm 저장소의 SHA-512와 대조하고 다르면 빌드가 멈춘다. 나머지 패키지는 `pnpm-lock.yaml`의 integrity로 검사하며 잠금 파일은 바꾸지 않았다. 배포처 서명은 따로 확인하지 않았다.

## 구조

- `scripts/container-start.mjs`가 관리 화면을 먼저 열고 DB가 응답하면 API를 시작한다. DB가 꺼져 있으면 기다린다.
- API는 컨테이너 안에서도 `127.0.0.1`에만 연다. 같은 컨테이너의 중계 포트 8000이 요청을 넘긴다. 기존 루프백 규칙과 앱 서버가 보낸 사용자 IP 확인을 그대로 쓰기 위한 구조다.
- 호스트에서는 `127.0.0.1:4000`과 `127.0.0.1:5174`로만 연다.
- `.env`는 읽기 전용으로 연결한다. 이미지와 컨테이너 설정에는 비밀값이 없다.
- 컨테이너는 일반 사용자(1000)로 실행하고 루트 파일 시스템은 읽기 전용이다. 첨부는 호스트의 `.local/storage`에 저장한다.

## 확인

| 항목 | 결과 |
|---|---|
| 기존 DB 컨테이너 삭제 후 새 컨테이너 연결 | 테이블 18개의 건수 동일 |
| `hub`를 먼저 시작, 동시에 시작, DB만 재시작 | 모두 API 200, `hub` 재시작 0회 |
| 정지 | 두 컨테이너 종료 코드 0, 합계 4초 |
| 관리 화면 | 로그인, 프로젝트 목록, 첨부 이미지, 로그아웃 정상 |
| 첨부 | 기존 9개 크기·해시 일치, 저장 후 되돌리기 성공 |
| 접속 범위 | 루프백 주소만 수신, LAN 주소 접속 실패 |
| 비밀값 | 이미지 파일, 이미지 이력, 컨테이너 설정에서 0건 |
| `pnpm verify:full` (`hub` 정지 상태) | 37/37, DB 권한 검사 통과, 종료 0 |

빌드는 세 번째에 성공했다. 처음 두 번은 관리 화면이 쓰는 `docs/board.css`와 글꼴이 빠져 종료 1이었다. DockSlate 화면의 버튼은 직접 누르지 않았고, 같은 컨테이너 시작 동작을 Docker 명령으로 확인했다. 두 앱의 위젯에서 새로 접수하는 과정은 이 구성에서 다시 확인하지 않았다.
