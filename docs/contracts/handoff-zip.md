# 개발 인수인계 ZIP 계약

## 1. 목적·권한

피드백 1건의 원문·화면·환경·댓글 및 첨부를 개발자가 **다른 웹 서비스의 개발 작업에 참고할 수 있도록** ZIP으로 내보냅니다. 기존 사진의 `README.md`, `feedback.json`, `images/`, `snapshots/`, `files/` 형태를 유지하되, 특정 서비스의 사내 경로/로그인/권한을 포함하지 않습니다.

- `member`, `admin`: 프로젝트 소속 + 피드백 열람 권한 확인 후 생성·다운로드
- `requester`: 다운로드 불가. 본인 피드백 상세/공개 댓글은 별도 API에서 조회
- 자료 저장 단계에서 마스킹 실패 또는 권한이 모호하면 ZIP 생성 거절. 외부 시스템으로 자동 전송 금지
- 내부 메모와 내부 첨부는 **ZIP에서 제외**. 향후 옵션으로도 무단 포함 금지

## 2. 아카이브 경로

```text
feedback-<feedback_id>-<YYYYMMDD-HHmm>.zip
└── feedback-<feedback_id>/
    ├── README.md
    ├── feedback.json
    ├── images/
    │   └── <capture-id>.png                # 존재하는 경우
    ├── snapshots/
    │   ├── <snapshot-id>.json             # rrweb 정적 DOM JSON (존재 시)
    │   └── <snapshot-id>.html             # 제한된 정적 HTML 사본 (존재 시)
    └── files/
        └── <attachment-id>.<extension>    # 공개 첨부가 있는 경우
```

비어 있는 폴더는 생략할 수 있습니다. 경로에는 서버가 생성한 UUID/안전한 이름만 사용합니다. 파일명 충돌, `../`, 절대경로, 경로 구분자, 제어문자를 차단합니다.

## 3. feedback.json — 버전 1

```json
{
  "schema_version": 1,
  "feedback": {
    "id": "<feedback-id>",
    "project_key": "sample-service",
    "kind": "bug",
    "title": "<제목>",
    "content": "<본문>",
    "status": "received",
    "requester": { "id": "<user-id>", "display_name": "<표시명>" },
    "assignee": null,
    "created_at": "<ISO-8601>",
    "updated_at": "<ISO-8601>"
  },
  "context": {
    "path": "/board",
    "screen_id": "board-list",
    "app_version": "demo-0.1.0",
    "browser": "<user-agent>",
    "viewport": { "width": 1280, "height": 720 },
    "scroll": { "x": 0, "y": 0 },
    "captured_at": "<ISO-8601>"
  },
  "target": { "selector_hint": null, "rect": null },
  "assets": [],
  "comments": [],
  "status_history": [],
  "exported_at": "<ISO-8601>"
}
```

위 값은 **스키마 설명용 자리표시자**입니다. 실제 출력은 DB 원본의 권한 필터링 결과를 사용합니다.

- `assets[]`: `{id, kind, path, sha256, size_bytes, content_type}`. MIME과 경로는 실제 검증값.
- `comments[]`: `{id, author: {id, display_name}, content, created_at, mentions: [{user_id, display_name}]}`. 공개 댓글만.
- `status_history[]`: 작성/담당/상태/재요청 변경 이벤트. 민감 내부 메모를 포함하지 않음.
- `context`에 쿼리스트링·해시·쿠키·토큰·개인 신원정보/사내 절대 경로·권한 부여 주장(`role.grants`)을 포함하지 않음.
- 스키마 변경 시 `schema_version`을 증분하고 이전 버전 읽기 테스트를 추가.

## 4. HTML/이미지 보존 조건

- 네이티브 접수의 `context`에는 `source: "native"`와 실행 환경이 추가되며 화면 경로는 `null`일 수 있다. 검토된 텍스트 첨부는 `files/<파일 ID>.txt`에 포함한다. 공개 범위와 SHA-256 검증은 동일하다.

- 원본 시각 증거는 이미지, 구조 재구성은 rrweb DOM JSON, 사람이 열어볼 정적 기록은 별도 HTML 사본.
- 정적 HTML은 스크립트·이벤트 핸들러·외부 문서·외부 네트워크 접근을 차단하고 민감 요소를 제거한 결과로만 생성.
- 오프라인 HTML 사본에도 제한된 CSP(`default-src 'none'`)를 적용하고 필요한 정적 스타일은 안전하게 포함. 링크·폼/버튼은 **동작하지 않는 정적 기록**으로 취급.
- 브라우저/스타일/이미지 리소스로 인해 HTML 복원이 불가능하면 ZIP에 가짜 HTML 파일을 넣지 않고 README에 제한 사유 명시.
- `screenshots`와 HTML이 일치하지 않으면 원본 이미지가 시각 증거의 기준. 어떤 리소스가 누락됐는지 기록.

## 5. README 생성 기준

`docs/templates/handoff-README.md`를 기본으로 해당 피드백의 제목·상태·URL 경로·본문·환경·공개 댓글·증거 파일 목록을 자동 채웁니다. 저장 당시 화면과 현재 서비스를 동등하게 취급하지 않습니다.

개발자 작업 순서: 읽기 → 분류(버그/개선/질문/불가) → 원인 확인 → 수정 전 검증 → 최소 수정 → 수정 후 검증 → 실제 화면 전후 캡처 → 커밋·결과 기록 → Admin 검토/요청자 답변.

자동 편집·자동 Git 커밋·시크릿/DB/운영 변경 지시는 포함하지 않습니다.

## 6. 수정 전후 증빙

ZIP 다운로드 후 작업한 개발자는 Admin에 **수동으로** 결과를 기록합니다.

| 데이터 | 규격 |
|---|---|
| `before_asset_id` | 원본 또는 별도 업로드한 수정 전 이미지 ID |
| `after_asset_id` | 실제 수정 후 화면 이미지 ID |
| `commit_hash` | 선택, 짧은/전체 Git SHA 문자열 |
| `commit_message` | 선택, 작업 설명 |
| `root_cause` | 원인 또는 확인 불가 이유 |
| `change_summary` | 실제 변경 내용 |
| `verification` | 실행 명령/실제 결과 |
| `requester_reply_draft` | 공개 답변 초안, 실제 발송과 별도 |

Admin에서 위 자료를 확인하고 반영 상태 변경 및 공개 답변을 작성합니다. 수정된 외부 서비스의 코드는 Feedback Hub에서 자동 변경하지 않습니다.

## 7. 검증 항목

- ZIP 해제 후 아카이브 구조/JSON 스키마/sha256/파일 크기 일치
- 사용자가 요청자거나 타 프로젝트 멤버일 경우 ZIP 응답 거부
- 내부 메모·비공개 파일 및 URL 쿼리·토큰·쿠키·`data-feedback-private` 값 미포함
- ZIP Slip·파일명 충돌·임의 확장자·한글 파일명·큰 파일 제한 시험
- HTML 오프라인 열람 시 자바스크립트 실행/네트워크 호출 없음
- 증빙 등록 시 원본 화면·피드백·댓글 변경 없음

## 8. 구현 제한과 무결성 경계

- ZIP은 표준 UTF-8 경로·CRC32의 비압축 형식이며 헤더 포함 40 MiB 이하, 항목 수 65,535 이하로 제한한다. 빈 디렉터리는 생략한다. 현재 허용 첨부는 검증된 PNG/JPEG/WebP다.
- 공개 저장 파일은 사용 직전에 DB의 기존 크기·SHA-256과 대조한다. 불일치하면 생성하지 않으며 기대 해시나 저장 원본을 덮어쓰지 않는다. 내부 첨부는 조회·읽기·목록에서 제외한다.
- DOM JSON은 다시 안전하게 정규화하고 알려진 서버 비밀값/민감 패턴을 제외한 파생본으로 내보낸다. HTML도 검증된 DOM에서 재생성한다. 카탈로그에는 ZIP 안의 실제 파생 바이트 크기·SHA-256을 기록한다. 저장 원본과 기존 해시는 보존한다.
- 텍스트의 알려진 서버 비밀값은 원문·JSON 이스케이프·URL 인코딩·Base64 표현을 제외하며 사내 절대 경로·URL 쿼리/해시도 제거한다. 이미지의 임의 문자를 OCR로 판독하는 검사는 아니므로 저장 전 사용자의 시각 검토가 필수다. 알려진 비밀값의 제외 조건을 확인할 수 없거나 최종 ZIP에서 검출되면 409로 거절한다.
- 최신 수집의 위치/시각을 feedback.json에 넣고 전체 수집의 상태·제약·위치를 README에 기록한다. 검증할 수 없는 기존 수집 자료는 성공으로 포장하지 않고 409로 거절한다.
- 전송 직전 ZIP 전체 SHA-256을 X-Content-SHA256 헤더로 제공하고 Admin에서 계산한 값과 대조한다. 누락/불일치 시 다운로드를 중단한다.
