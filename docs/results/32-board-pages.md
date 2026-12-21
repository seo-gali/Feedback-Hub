# 관리 화면과 공개 체험 보드

2026-12-21 · 변경 전 GitHub Pages 루트 HTTP 404, overview.html HTTP 200. 공개 저장소의 has_pages 값은 true였다.

- README.md에서 [체험 보드](https://seo-gali.github.io/Feedback-Hub/)와 [사용 흐름](https://seo-gali.github.io/Feedback-Hub/overview.html)을 연결하고 실행 안내는 docs/local-start.md로 옮겼다.
- docs/index.html은 예시 데이터만 사용한다. docs/overview.html에서 체험 보드로 돌아갈 수 있다. docs/board.css를 Admin과 공유한다.
- apps/admin/src의 App.tsx, FeedbackBoard.tsx, main.tsx, styles.css에서 필터, 초기화, 작성 양식, 목록과 빈 화면을 정리했다.
- pnpm context --start, pnpm preflight, pnpm --filter @feedback-hub/admin build 종료 0. JS 묶음 524.84 kB로 Vite 크기 경고가 남았다.
- 로컬 Chrome Playwright 검사 종료 0. 체험 보드의 프로젝트·상태 변경, 초기화, 상세 선택, 검색 결과 없음, 접수 과정 이동을 확인했다. 실제 Admin에서 로그인, 작성 양식 열기, 필터 초기화, 프로젝트 이동, 로그아웃을 확인했다. 320·390·768·1280px에서 문서 가로 넘침이 없었다.
- pnpm verify:changed 및 pnpm diagnose --verify 종료 1. 전용 DB 지정 누락으로 TEST_DATABASE_REQUIRED가 발생했다. 기존 격리 DB를 연결하는 pnpm verify:full 종료 0. 34단계 통과, 실패·미실행 0, DB 권한 검사와 임시 권한 회수 성공. 로컬 기록은 .local/workflow/report-25ed6fe1-0166-49be-81de-16a8a84d6a44.md에 있다.
- 로컬 검사 시 기존 미커밋 apps/admin/vite.config.ts 변경이 적용된 상태였다. 해당 파일은 이번 반영 범위에서 제외했다.
