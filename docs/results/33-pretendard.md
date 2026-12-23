# 프리텐다드 웹폰트

2026-12-21 · [Pretendard v1.3.9](https://github.com/orioncactus/pretendard/tree/5c41199ea0024a9e0b2cb31735265056e5472d76) · SIL Open Font License 1.1. 원본 바이너리와 라이선스를 변경 없이 보관한다. 패키지 설치 없음.

| 저장 파일 및 원본 | 바이트 | SHA-256 |
| --- | ---: | --- |
| [PretendardVariable.woff2](https://raw.githubusercontent.com/orioncactus/pretendard/5c41199ea0024a9e0b2cb31735265056e5472d76/packages/pretendard/dist/web/variable/woff2/PretendardVariable.woff2) | 2057688 | 9599f12fd42fc0bce1cd50b47a0c022e108d7aa64dd0d1bb0ed44f3282d900b4 |
| [Pretendard-LICENSE.txt](https://raw.githubusercontent.com/orioncactus/pretendard/5c41199ea0024a9e0b2cb31735265056e5472d76/LICENSE) | 4418 | d31ddd9f2bed32fd7e302a205cf2380ba0de6529152d239ef99cfb6f261bfc04 |

GitHub API의 태그 커밋과 Git 트리에서 원본 크기와 객체 ID를 확인했다. 내려받은 바이트의 Git 객체 ID를 각각 49c54b5152a184a243e85f7281ed338b6569987e, c0592ca0072da4537bdc064eb935d88e9bb4361d와 대조하고 저장 후 SHA-256을 기록했다. 파일은 docs/fonts에 있다.

## 위젯 연동

외부 사이트는 자체 스타일시트에서 아래 글꼴을 등록한다. 사이트의 정적 경로에 맞게 URL을 지정하고 라이선스도 함께 제공한다. 위젯은 호스트의 글꼴을 사용하며 외부 CDN을 호출하지 않는다. 호스트와 사용자 시스템에 글꼴이 모두 없으면 기본 산세리프가 사용된다. 위젯 SDK 변경으로 기존 연동에 새 번들을 반영할 때는 SRI를 다시 검증해야 한다. 이번 변경으로 BoilerOps를 수정하지 않았다.

```css
@font-face {
  font-family: "Pretendard Variable";
  src: url("/fonts/PretendardVariable.woff2") format("woff2");
  font-weight: 100 900;
  font-display: swap;
}
```
