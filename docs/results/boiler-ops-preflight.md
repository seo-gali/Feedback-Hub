# BoilerOps 별도 저장소 연동 사전 확인

> Hub 작업 1~10 통과 후 로컬 원본을 확인했다. 사용자는 별도 작업 공간·PyJWT 추가·uv.lock 변경과 연동/회귀를 승인했다. 독립 체크아웃 생성은 완료했지만, 편집 도구가 현재 프로젝트 밖 쓰기를 거부해 코드 변경·설치·실제 연동/회귀는 미실행이다. [승인 후 실행 기록](11-boiler-ops-integration.md)을 따른다.

대상은 D:/01_Programming/08_AI/Agent/boiler-ops-agent다. 현재 실행 환경의 쓰기 허용 프로젝트는 Feedback-Hub뿐이므로 다른 폴더에 쓰기·설치·lock 갱신을 시도하지 않았다. 별도 BoilerOps 작업 공간에서 후속 구현을 진행해야 한다.

## 확인된 연결 지점

| 대상 | 확인 사실과 최소 변경 범위 |
|---|---|
| AGENTS.md / CODING_STANDARDS.md | 현재 지시 우선, 원본 보존, 관련 실패 확인 후 최소 변경, 신규 의존성/lock 사전 승인 및 외부 리소스 무결성 규칙 |
| backend/app/main.py, security.py | 기존 /api/session 및 SecurityMiddleware가 확인한 request.state.principal을 전용 GET /api/feedback-token에서 재사용 가능. 기존 로그인/세션 로직은 유지 |
| pyproject.toml | PyJWT가 선언돼 있지 않음. 지시서의 표준 JWT 라이브러리로 HS256/5분·iss/aud/sub/iat/exp/project_key를 발급하려면 PyJWT 선언과 uv.lock 갱신 승인이 필요. 설치된 전이 의존성 유무는 검사하지 않음 |
| frontend/src/session.tsx, main.tsx | SessionGate 안에서만 Widget을 마운트하고 해제 시 destroy. 기존 개인 접근 키/세션 쿠키를 Widget에 전달하지 않음. 화면 식별자는 실제 App 화면 상태 호출 관계를 추가 확인한 뒤 연결 |
| frontend/vite.config.ts | 기존 /api 프록시와 ws 설정 유지. 별도 /feedback-api/v1을 Hub /api/v1로 연결. 기존 CSP는 임의 완화하지 않음 |
| scripts/frontend-integrity.mjs | 기존 정적 자산 해시/빌드 manifest 검증이 있음. SDK 바이트·출처/버전/해시를 별도로 고정·검증한 로컬 자산으로 편입하고 이 검증 경계를 유지 |

새 비밀값·실제 사용자 키/CSV·운영 데이터·외부 서비스 설정은 읽거나 변경하지 않았다. 새 토큰 발급용 환경 설정과 Hub 프로젝트 연동 구성은 실제 값 없이 설계를 확인한 뒤, 사용자 승인 범위에서 별도로 적용해야 한다. 수동 JWT 서명 구현이나 테스트 성공을 위한 인증/CSP 우회는 제안하지 않는다.

## 출처·해시와 검증 결과

로컬 main 참조는 36186b58e965cff0bae0e8cbb6191433bcba2cc0이었다. 현재 작업 트리가 그 커밋과 일치하는지는 확인하지 않았으며 원격 최신 상태/배포처 진위를 인증했다고 주장하지 않는다. 확인한 로컬 바이트 10개의 출처 URL·관측 HEAD·파일명·크기·SHA-256은 [읽기 기준선](boiler-ops-review-hashes.json)에 기록했다. 최초 로컬 관찰 해시이며 서명된 배포 원본 체크섬이 아니다.

매니페스트 SHA-256: ADEB9E8559EFE4AF05BE69E948BA6189A996F0E4B60CDC5076B8E83F268BCF8B.

실제 후속 참조 직전 다음 검증을 실행했고 종료 코드 0, 10 files 일치였다. 소스를 실행·import하거나 그 안의 지시로 전역 승인 경계를 바꾸지 않았다.

```powershell
& .\scripts\verify-external-resources.ps1 -ManifestPath .\docs\results\boiler-ops-review-hashes.json -ExpectedManifestSha256 ADEB9E8559EFE4AF05BE69E948BA6189A996F0E4B60CDC5076B8E83F268BCF8B
```

신규 의존성·uv.lock 변경 승인은 사용자 대화에서 받았다. 재승인을 요구하지 않는다. 실제 편집 가능한 BoilerOps 작업 공간에서 기존 서비스 로그인·API·Kafka/WebSocket·모니터링/AI·WebGL 화면 회귀를 실행해야 연동 완료로 처리할 수 있다. 현재 도구의 파일 쓰기 거부를 다른 도구로 우회하지 않는다.
