# PICOLLA 홈화면 아이콘

2026-12-11: 손목사님이 고르신 2안 — 스튜디오 조명 아래 겹친 폴라로이드 세 장
(`downloads/picolla-icon-2.png`, 1254×1254) — 을 홈화면 아이콘과 파비콘으로 씁니다.
이전의 금색 P 벡터 아이콘은 이 사진 아이콘으로 대체했습니다(이전 파일은 git 기록에 남아 있습니다).

## 파일

모두 `dist/` 바로 아래에 있고, 주소도 `/` 기준입니다.

- `dist/apple-touch-icon.png`: 아이폰·아이패드 홈 화면용 180×180 PNG.
- `dist/icon-192.png`, `dist/icon-512.png`: 웹앱 설치(안드로이드·데스크톱)용 PNG.
- `dist/maskable-512.png`: 안드로이드 원형·둥근 사각형 마스크용 512×512 PNG.
  사진을 흐리게 깐 배경 위에 74% 크기로 앉혀 마스크에 잘리지 않게 했습니다.
- `dist/favicon.png`: 브라우저 탭 아이콘 64×64 PNG.
- `dist/favicon.ico`: 16·32·48 크기를 담은 예비 파비콘. 브라우저가 `/favicon.ico`를 먼저 찾는 경우를 위해 둡니다.
- `dist/manifest.json`: 앱 이름, 시작 주소, 아이콘, 독립 창 실행 설정.

`dist/index.html`의 `<head>`가 위 파일을 `?v=2`와 함께 연결합니다. 아이콘 그림을 다시 바꾸면
`?v=` 숫자를 올려 브라우저·기기의 예전 캐시를 피합니다.

## 원본과 다시 만들기

원본 사진 `downloads/picolla-icon-2.png`에서 Pillow(LANCZOS)로 줄여 만들었습니다.
크기는 180·192·512·64이며, maskable만 위에 적은 방식으로 따로 합성합니다.

## 사용과 검수

운영 주소: https://picolla.with4him.workers.dev/

- 아이폰·아이패드: Safari의 공유 메뉴에서 **홈 화면에 추가**.
- 안드로이드: Chrome 메뉴에서 **홈 화면에 추가** 또는 **앱 설치**. 메뉴 이름은 기기에 따라 다를 수 있습니다.
- 이미 추가한 바로가기에 예전 아이콘이 남아 있으면 해당 바로가기를 지우고 다시 추가합니다.

설치 후 PICOLLA 이름과 폴라로이드 아이콘이 표시되고, 아이콘을 누르면 사이트의 첫 화면이 독립 창으로 열리는지 실제 기기에서 확인합니다. 브라우저 검수만으로 실제 기기 설치 완료를 대신하지 않습니다.

이 변경은 아이콘과 설치 메타데이터만 다룹니다. 오프라인 캐시나 사진의 영구 저장 기능은 추가하지 않습니다.

설치 요건 참고: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
