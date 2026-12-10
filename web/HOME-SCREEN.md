# PICOLLA 홈화면 아이콘

2026-12-10: 최신 `main`의 검은 바탕과 금색 P 아이콘을 홈화면용으로 확장했습니다.

## 파일

- `dist/icons/picolla.svg`: 일반 앱 아이콘 원본. 글자를 패스로 저장해 기기의 폰트에 의존하지 않습니다.
- `dist/icons/picolla-maskable.svg`: 안드로이드의 원형·둥근 사각형 마스크용 원본. P 전체가 중앙 안전 영역 안에 들어가며 배경은 불투명합니다.
- `dist/icons/icon-192.png`, `icon-512.png`: 웹앱 설치용 PNG.
- `dist/icons/maskable-512.png`: 안드로이드 마스크용 PNG.
- `dist/icons/apple-touch-icon.png`: 아이폰·아이패드용 180×180 PNG.
- `dist/icons/favicon.svg`, `favicon-32.png`, `dist/favicon.ico`: 브라우저 탭 아이콘.
- `dist/manifest.webmanifest`: 앱 이름, 시작 주소, 아이콘, 독립 창 실행 설정.

PNG는 해당 SVG를 지정된 크기로 렌더링한 파일입니다. 아이콘을 바꾸면 SVG와 PNG를 함께 갱신합니다.

## 사용과 검수

운영 주소: https://picolla.with4him.workers.dev/

- 아이폰·아이패드: Safari의 공유 메뉴에서 **홈 화면에 추가**.
- 안드로이드: Chrome 메뉴에서 **홈 화면에 추가** 또는 **앱 설치**. 메뉴 이름은 기기에 따라 다를 수 있습니다.
- 이미 추가한 바로가기에 예전 아이콘이 남아 있으면 해당 바로가기를 지우고 다시 추가합니다.

설치 후 PICOLLA 이름과 P 아이콘이 표시되고, 아이콘을 누르면 사이트의 첫 화면이 독립 창으로 열리는지 실제 기기에서 확인합니다. 브라우저 검수만으로 실제 기기 설치 완료를 대신하지 않습니다.

이 변경은 아이콘과 설치 메타데이터만 추가합니다. 오프라인 캐시나 사진의 영구 저장 기능은 추가하지 않습니다.

설치 요건 참고: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
