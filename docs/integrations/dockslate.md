# DockSlate — 로컬 Docker 엔진 사용

- 소스: https://github.com/seo-gali/dockslate (2026-11-20 확인한 공개 README 기준)
- 공개 설명: 전용 WSL 2 엔진 준비, 이미지·컨테이너 관리, Dockerfile·Compose 빌드/실행 지원. Windows 설치형은 Docker CLI를 제공하며 Docker Desktop 없이 동작하도록 안내.
- 이번 프로젝트에서 **Docker Engine/Compose 공급자**로 사용. Feedback Hub 코드·DB·관리 대시보드에 DockSlate의 UI 또는 API를 연동하지 않음.

## 사전 확인 — 읽기 전용

새 PowerShell:

```powershell
docker context show
docker info --format '{{.ServerVersion}}'
docker compose version
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

- 위 명령 중 하나라도 실패하면 DockSlate 엔진 상태/CLI 경로를 먼저 검사. Docker Desktop을 추가 설치하거나 Docker context를 자동 전환하지 말 것.
- DockSlate 포터블 버전에서는 README가 `bin\docker.exe` 사용을 안내. 실제 설치 위치에 맞는 CLI를 사용.
- 포트 충돌 및 기존 Compose 프로젝트 확인: BoilerOps Kafka 호스트 포트는 `KAFKA_HOST_PORT`(기본 9092), Hub Postgres 호스트 포트는 `FEEDBACK_DB_PORT`(기본 55432)로 구분.

## 각 프로젝트 분리

- BoilerOps 저장소 `docker-compose.yml`: Kafka (설비 데이터 재생 및 기존 앱 운영). 기존 설정/볼륨/암호를 변경하지 않음.
- Feedback Hub 저장소 `docker-compose.yml`: PostgreSQL (피드백, 댓글, 멘션, 알림 등). 오직 Hub의 `docker compose up -d postgres`로 기동.
- 두 저장소 모두 Compose 파일의 project name/실행 디렉터리로 분리. `docker compose down -v`, `docker system prune`, `wsl --unregister` 등 데이터 손상 명령은 사용하지 않음.
- 복수 Docker context·다른 WSL 배포판이 있을 때 엔진을 임의 변경/병합하지 않음.

## 검증 기준

1. `docker info`로 연결 확인. DockSlate가 실제 현재 Docker 엔진인지 로컬에서 확인.
2. `docker compose up -d postgres` 후 Hub DB 상태 검사.
3. BoilerOps `npm start` 실행에서 Kafka 연결이 기존처럼 동작하는지 독립 확인.
4. `docker ps`에서 Kafka·PostgreSQL이 각각 존재하고 포트 충돌이 없는지 확인.

위 성공 여부는 **이 프로젝트 ZIP 작성 환경에서 실행 검증되지 않았음**.
