# Feedback Hub

웹 화면에서 발견한 문제, 데스크톱 오류, CLI 실행 실패를 한 프로젝트 보드에서 추적합니다. 제보가 들어온 순간부터 담당자 배정, 수정 확인, 재요청까지 한 이슈에 기록합니다.

**[보드 체험하기 ↗](https://seo-gali.github.io/Feedback-Hub/)**　·　[화면 캡처부터 개발 전달까지](https://seo-gali.github.io/Feedback-Hub/overview.html)　·　[로컬에서 실행하기](docs/local-start.md)

[![기록 노트 프로젝트의 예시 피드백 8건이 접수, 검토 중, 진행 중, 반영됨으로 나뉜 보드](docs/board-preview.png)](https://seo-gali.github.io/Feedback-Hub/)

> 공개 보드는 로그인 없이 예시 데이터로 체험할 수 있습니다. **진행 중 → 모바일에서 저장 버튼이 가려져요**를 열고 담당자와 최근 댓글을 확인해 보세요.

## 저장 버튼이 가려진다는 제보가 들어오면

| 단계 | 누가 무엇을 하나요? |
| --- | --- |
| **접수** | 사용자가 웹 위젯에서 문제가 생긴 영역을 선택하고 화면과 설명을 보냅니다. |
| **검토** | 관리자가 화면 경로와 캡처를 확인하고 프로젝트 구성원 한 명을 담당자로 지정합니다. |
| **진행** | 담당자는 댓글로 재현 조건을 묻고 필요한 동료를 멘션합니다. 팀 내부 메모는 요청자에게 공개되지 않습니다. |
| **반영** | 담당자가 수정 결과를 남깁니다. 같은 문제가 다시 발생하면 요청자가 기존 이슈에서 재요청할 수 있습니다. |

## 내 PC에서 켜기

DockSlate의 컨테이너 화면에서 `feedback-hub18` 그룹 줄에 마우스를 올리고 시작 버튼을 누릅니다. DB, API, 관리 화면이 함께 켜지면 [관리 화면](http://127.0.0.1:5174)을 엽니다. 끌 때는 같은 줄의 중지 버튼을 누릅니다.

컨테이너를 처음 만들 때와 코드를 바꾼 뒤에는 다음 명령을 한 번 실행합니다.

```powershell
docker compose up -d --build --wait
```

처음 설치한다면 `.env` 작성과 DB 준비가 먼저 필요합니다. 순서와 주의할 점은 [로컬에서 실행하기](docs/local-start.md)에 있습니다.

## 프로젝트에 연결하기

| 연결 대상 | 수집하거나 전달하는 정보 | 시작하기 |
| --- | --- | --- |
| 웹 서비스 | 화면 캡처, 선택한 요소, 정적 화면 기록 | [위젯 SDK](docs/contracts/widget-sdk.md) |
| 데스크톱·CLI | 앱 버전, 실행 환경, 오류 설명, 첨부 파일 | [Rust 호출 예시](docs/integrations/project-clients.md) |
| AI 개발 세션 | 개발 도구, 모델, 작업 폴더, 활동 시각 | [Codex 세션 연결](docs/integrations/project-clients.md) |
| 개발팀 인수인계 | 재현 자료와 처리 기록 | [ZIP 구성](docs/contracts/handoff-zip.md) |

개발 세션 연동은 프롬프트·응답 전문이나 소스코드를 자동 수집하지 않습니다.

[REST API](docs/contracts/api.md) · [시스템 구조](docs/architecture/system.md) · [권한과 데이터 격리](docs/architecture/data-and-auth.md) · [검증 기록](docs/results/README.md)
