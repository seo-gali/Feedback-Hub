# 문서·검증 결과 목록

최근 실행 검증은 2026-11-27의 [22번 원본 검사](22-original-preflight.md)다. 이 목록은 기존 결과를 정리하며 새 테스트 실행을 뜻하지 않는다. 과거 로그·해시·패치·JSON 증거는 각 결과 문서에서 확인한다.

## 현재 판정

| 대상 | 판정·범위 |
|---|---|
| Hub 작업 1~10 | 개별 기능 검증 완료. [누적 기록](01-implementation.md)과 [전체 업무 E2E 기록](10-e2e.md) |
| 별도 BoilerOps 후보 | [실제 브라우저·API 연동](20-integration-check.md) 검증. 실제 원본 검증과 구분 |
| 확정 v3 패치 | [15개 파일·격리 적용·인증·타입·빌드](21-original-integration-ready.md) 검증 |
| BoilerOps 원본 | [`git apply --check` 종료 0](22-original-preflight.md). 8개 수정 대상 해시 일치·7개 추가 경로 충돌 없음. 실제 적용 없음 |
| 원본 Git 작업 트리 | `git status` 종료 128. 기존 변경·스테이징·미추적 전체 미확인 |
| 전체 `npm test` | 미통과. PowerShell 실행 정책으로 중단. 외부 리소스·운영 테스트 DB 설정도 별도 제약 |
| 백업 | [로컬 백업·무결성·격리 복원](19-scheduled-backups.md) 검증 완료. 현 단계 작업 종료 |

## 목적별 문서

| 목적 | 문서 |
|---|---|
| 시각 자료 | [그림으로 보는 Feedback Hub](../overview.html) |
| 실행·개발 환경 | [프로젝트 README](../../README.md) |
| 기획·완료 기준 | [기획서](../../.project/plan.md), [구현 지시](../instructions/01-implementation.md) |
| 구조·권한 | [시스템](../architecture/system.md), [데이터·인증](../architecture/data-and-auth.md), [캡처·저장](../architecture/capture-and-storage.md) |
| 기능 계약 | [API](../contracts/api.md), [SDK](../contracts/widget-sdk.md), [인수인계 ZIP](../contracts/handoff-zip.md) |
| 원본 적용 준비 | [확정 패치·격리 검증](21-original-integration-ready.md), [적용 절차](21-boiler-ops-apply.md), [원본 최종 검사](22-original-preflight.md) |
| 보안·운영 위험 | [출시 준비 점검](13-release-readiness.md), [실행 DB 권한](17-database-runtime-role.md), [요청량·저장량·댓글 중복](18-operational-stability.md) |
| 실제 Kafka·AI·복원 | [15번 검사](15-kafka-ai-backup.md). 원본 적용 후 회귀를 대체하지 않음 |
| 주석 정책·이관 | [16번 정리](16-comment-review.md), [저장소 스킬](../../skills/delete-comment/SKILL.md) |
| 전체 명령·실패 이력 | [누적 구현 기록](01-implementation.md) |

## 종료·보류·미검증 구분

- 백업은 현 단계 종료다. `BACKUP_EXTERNAL_DIR` 공백·예약/자동 삭제 비활성을 유지한다. 외부 경로를 추가 요청하지 않는다.
- 외부 백업·예약·30일 보존 정책은 실제 운영 배포 준비 단계에서 검토한다. 기존 DB·첨부·백업을 보존한다.
- 실제 원본 적용은 별도 명시적 지시가 필요하다. 원본 Git 상태 전체 확인과 적용 후 회귀는 남아 있다.
- 실제 배포·운영 Caddy/TLS·롤백은 미검증이다.
- 개별 API 통과, 격리 사본 통과, 과거 브라우저 통과를 현재 전체 테스트 통과나 원본 실행 성공으로 표시하지 않는다.
