# bluecity

도시 창작 게임 웹 MVP 프로토타입입니다.

UI는 PR#1 파랑 톤을 유지하고, 외부 무료 애셋(Kenney CC0 GLB · Lucide ISC 아이콘 · 단색 플랫 텍스처)을 적용합니다. 출처·라이선스는 [`docs/assets-licenses.md`](./docs/assets-licenses.md)를 참고하세요.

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

## 검증

```bash
npm test
# 서버 실행 중일 때(선택):
npm run test:browser
```