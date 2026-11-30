# Blue City

웹 도시 창작 프로토타입. 흰 배경, 파랑·하양 팔레트, 45°·√2 칸 스냅 도로.

## 실행

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

열기: http://127.0.0.1:8080

## 조작

- 드래그로 도로 그리기
- 각도 45° 스냅 (직교·대각만)
- 직교 칸 길이 `L`, 대각 칸 `L×√2`

## 디자인

팔레트·모션은 `docs/design-tokens.md`(프로젝트 스토어)를 읽어 `src/tokens.js`·`styles.css`에 반영.
