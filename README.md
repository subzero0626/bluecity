# bluecity

도시 창작 게임 웹 MVP 프로토타입입니다.

기능 베이스는 도로 드래그 MVP이고, 파랑 UI 토큰·토스트·모드칩·진행바 피드백을 통합했습니다.

## 실행 방법

정적 파일만 사용하므로 간단한 HTTP 서버로 실행합니다.

```bash
cd /agent/repos/bluecity
python3 -m http.server 8080 --bind 127.0.0.1
```

브라우저에서 `http://127.0.0.1:8080` 접속

## 조작

- 좌클릭 드래그: 도로 생성 (15도 단위 각도 스냅)
- 우클릭 드래그: 카메라 팬
- 마우스 휠: 줌
- Undo / Ctrl+Z: 직전 작업 되돌리기
- 저장: localStorage 저장 (빈 월드는 기존 세이브 덮어쓰기 차단)
- 불러오기: localStorage에서 복원
- 초기화: 현재 세션 상태 제거 (Undo로 복구 가능)

## 목표 지표

- 도로 5 / 건물 10 / 교차로 2
- HUD 진행바 + 상태줄/토스트로 성공·실패 피드백

## 외부 에셋

- 정책: [`docs/assets-license.md`](./docs/assets-license.md)
- 출처·라이선스 표: [`docs/assets-licenses.md`](./docs/assets-licenses.md)
- 수용 목록: [`assets/registry.json`](./assets/registry.json)
- Kenney CC0 GLB · Lucide ISC 아이콘 · 플랫 텍스처 적용. 복제 금지 상업 게임 에셋은 거부.

## 검증

```bash
npm test
# 서버 실행 중일 때(선택):
npm run test:browser
```
