# bluecity

도시 창작 게임 웹 MVP 프로토타입입니다.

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
- 저장: localStorage 저장
- 불러오기: localStorage에서 복원
- 초기화: 현재 세션 상태 제거