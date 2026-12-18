# ADR 0005 — 실행 Node를 24에서 26으로 전환

상태: 2026-12-18 사용자 승인으로 적용. 로컬 개발 환경 기준이며 운영 배포 적용은 아님.

근거: Node 24는 2026-10-20부터 유지보수 단계로 치명적 수정만 받고 2028-04-30에 지원이 끝난다. Node 26은 2026-10-28부터 활성 LTS이며 지원 종료는 2029-04-30이다. 2026-12-17 Node.js가 26.0.0~26.15.0의 JSON.parse 원격 코드 실행 취약점(CVE-2026-143945)을 26.15.1에서 수정했다고 공지했다([공지](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability)). 이 PC의 Node 24를 제거하고 26.15.1 하나로 통일했으므로 요구 버전을 26.15.1 이상 27 미만으로 정했다.

영향: `.nvmrc`, 루트 `package.json`의 `engines`, `scripts/setup.ps1`과 `workflow.mjs doctor`의 주 버전 검사를 26으로 바꿨다. `.npmrc`의 `engine-strict=true`는 유지한다. 네이티브 의존성은 argon2 하나이며 Node-API 프리빌드라 주 버전 변경으로 다시 빌드하지 않는다.

도구 해시: `workflow-hub.mjs`의 `node.exe` 고정값을 공식 24.24.0 값에서 26.15.1 값으로 바꿨다.

| 항목 | 값 |
|---|---|
| 출처 | https://nodejs.org/dist/v26.15.1/SHASUMS256.txt (`win-x64/node.exe`) |
| 설치 경로 | `C:\ProgramData\nvm\v26.15.1\node.exe` (nvm-windows 1.2.2) |
| 크기 | 100523336 bytes |
| SHA-256 | `b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e` (설치본과 공식 값 일치) |
| 이전 값 | 24.24.0 `48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e`, 91081032 bytes |

대안: Node 24.24.0을 이 프로젝트 전용으로 다시 설치하는 방법이 있다. 24는 이번 취약점의 영향은 없지만 유지보수 단계라 곧 다시 전환해야 하므로 택하지 않았다.
