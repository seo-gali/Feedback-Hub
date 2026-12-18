# ADR 0001 — 서버 비밀과 실행 권한의 경계

상태: 비밀/세션 정책 적용. 2026-11-25 로컬 Hub의 런타임 DB 역할 분리 적용·검증 완료. 운영 배포 적용은 아님.

Hub API와 호스트 FastAPI가 공유하는 JWT 서명 비밀은 두 서버에서만 조회한다. 브라우저 빌드에는 넣지 않으며 DB에는 값 대신 허용된 환경 변수 이름을 저장한다. 환경 파일을 Git에서 제외하는 것만으로 공개 빌드 노출이 막히지는 않는다.

Hub 내부 계정은 Argon2id 비밀번호 해시를 사용한다. HttpOnly 세션 쿠키는 브라우저가 보관하고 DB에는 세션 토큰의 해시만 저장한다. DB 읽기 권한의 침해가 원문 세션 토큰 재사용으로 이어지는 범위를 줄이기 위한 선택이다. 호스트 JWT의 역할 주장으로 Hub 관리자 권한을 부여하지 않는다.

API의 DATABASE_URL은 feedback_hub_app으로 전환하고 마이그레이션·최초 관리자 CLI는 MAINTENANCE_DATABASE_URL을 사용한다. [권한 SQL](../security/database-role-review.sql)의 역할/GRANT를 로컬에 적용했다. 앱은 소유권·관리자 속성·특권 상속을 갖지 않으며 서버 시작 시 실제 DB에서 이를 검사한다. 적용 전 백업/복원과 제한 계정의 실제 API·브라우저 검증을 수행했다. [실행 기록](../results/17-database-runtime-role.md)에 현재 범위와 실패 이력을 보존한다. 실제 비밀번호는 SQL/문서/명령 인수에 쓰지 않았다.

이관 출처: .env.example의 서버 전용 비밀 설명, 003_architecture.sql의 11·25·34행, database-role-review.sql의 1·2·28·29행. 적용된 마이그레이션의 원본 주석은 바이트 보존 때문에 남기며 활성 설명은 이 ADR에서 관리한다.
