# Round 02 계획서

작성: 총괄 디렉터 · 기준: `BRIEF.md` 맨 위 **사용자 확정 사항**(본문보다 우선) + `team/round-01/report.md`
인원: dev 1 · design 1 · test 1 (`team/RULES.md`)

## 1. 목표
1. 도로 규칙을 사용자 확정 규칙으로 되돌린다: **8방향(45°) · 1칸 단위 · 한 획 최대 6칸 · 첫 도로만 빈 곳 시작 · 이후는 기존 도로의 칸 점에서만 시작 · 가로지르면 칸 점에 교차로**.
2. 화면 전체를 **파랑·흰 단색 명암**으로 바꾼다(경고 빨강만 예외). 집·나무·도로·바닥은 밝기만으로 구분된다.
3. R1 지적 반영: 지붕만 떠 보이는 집 제거, 6칸 초과 처리 일관화, 시작 배율 한 단계 멀게 + 휠 줌 일정, 스냅이 걸렸음을 보여주는 신호, 시작할 수 없는 곳에서 드래그하면 이유 안내.
4. R1의 좋은 점은 그대로: 미리보기, 빨간 불가 표시 + 하단 문구, 되돌리기 정합성, 교차로 이음, 그리는 중 카메라 고정.

## 2. 도로 규칙 (dev·test 공통 기준)
- **격자**: 첫 도로의 시작점이 격자 원점. 이후 모든 도로 점은 이 원점 기준 `CELL_L` 격자 점 위에 놓인다(대각 1칸 = (L, L) 이동 = 길이 L√2).
- **방향**: 드래그 각도를 45° 단위로 반올림(8방향). 자유 각도·자석·Shift 고정은 **삭제**.
- **길이**: 방향 축 투영 길이 ÷ 한 칸 길이(직교 L, 대각 L√2)를 반올림 → 1~6칸. 0칸(반 칸 미만)은 조용히 무시.
- **6칸 초과**: 항상 **6칸에서 자른 도로를 생성** + 하단 문구. 미리보기 단계부터 끝이 빨갛게 보인다. 손 뗀 뒤 잘린 끝에 빨간 링이 약 0.6초 남는다. "무반응"은 없다.
- **시작**: 도로가 0개면 아무 곳(포인터에서 가장 가까운 격자 점으로 반올림). 1개 이상이면 기존 도로의 **끝점 또는 몸통의 칸 점**만 가능. 포인터가 도로 위(`ROAD_HIT_RADIUS` 안)면 그 도로의 가장 가까운 칸 점으로 붙는다. 도로 밖에서 드래그하면 도로를 만들지 않고 이유 문구(`copy.denyStartOffRoad`)를 띄운다.
- **끝·교차**: 끝이 기존 도로 위 칸 점에 닿으면 이어진다(ㄱ·T). 기존 도로를 가로지르면 교점에 교차로 디스크. 교점이 칸 점이 아닌 경우(대각×대각이 반 칸에서 만남)는 **거부** + `copy.denyOffGrid`. 같은 선 위로 겹치면 거부 + `copy.denyOverlap`.
- **불가 = 반드시 이유**: 반 칸 미만 클릭을 빼면, 손을 뗐는데 도로가 안 생기는 모든 경우에 하단 문구가 뜬다.

## 3. dev 작업
수정 파일: `snap.js`, `roads.js`, `main.js`, `index.html`, `shapes.js`, `props.js`, `cars.js`. (`history.js`, `road-batch.js`, `pan-camera.js`는 회귀가 있을 때만.) 디자인 파일 수정 금지. 새 토큰은 R1처럼 `import * as T` + 기본값으로 읽는다.

- **D1 스냅 규칙** (`snap.js`): 2장 규칙으로 재작성. `snapStroke` 반환에 `cells`(정수 1~6), `status: "ok"|"tooShort"|"overLimit"|"overlap"|"offGrid"|"startOffRoad"` 유지·추가. `resolveStrokeStart`는 도로가 있을 때 칸 점이 아니면 `null` + 이유 반환. 격자 원점은 첫 도로 커밋 시 저장, 모든 도로가 Z로 사라지면 초기화. 자석·Shift 코드 삭제.
- **D2 교차로** (`roads.js`): `segmentCrossings` 결과가 칸 점이면 디스크(참조 카운트 유지), 아니면 `offGrid`. `seg.cells` = 정확한 정수, `seg.diagonal`, `seg.crossings` 유지. detach/attach 계약 변경 없음.
- **D3 스냅 신호** (`roads.js`, `main.js`, `index.html`):
  - 대기 중: 포인터 근처(약 1.5칸) 도로 위 시작 가능 칸 점에 작은 점, 실제로 잡힐 점에 링(`tokens.snapDot`, `accent`).
  - 드래그 중: 미리보기 도로 위 **칸마다 눈금 점** + 끝에 링 + 포인터 옆 `n / 6` 칸 수 표시(`<span id="draw-count" class="draw-count" hidden>`). 방향이 바뀔 때 미리보기가 다음 방향으로 "딱" 넘어가게(보간 없음).
  - 6칸 초과·불가: 미리보기·끝 링을 `tokens.deny`로. 
- **D4 문구** (`main.js`): status별로 `copy.*`를 `#toast-fail`에 표시. R1 요청 반영 — 퇴장 시 `is-in` 먼저 제거 → `--motion-toast-out` 후 `hidden`. 첫 도로 후 `emptyHint` 대신 `copy.hintAfterFirst`를 한 번(약 3초) 보여 준다.
- **D5 카메라** (`main.js`): 시작 배율은 `CAMERA_FRUSTUM`(design이 상향). 휠은 `deltaY` 크기가 아니라 **틱 단위**: 마우스(`deltaMode` 1 또는 |deltaY|≥50)는 틱마다 `ZOOM_WHEEL_FACTOR` 곱/나눗셈, 트랙패드는 deltaY 100 누적마다 1틱. 커서 중심 줌·그리는 중 카메라 고정 유지.
- **D6 색 연결** (`shapes.js`, `props.js`, `cars.js`): 평지붕은 `tokens.roofFlat ?? tokens.roof`, 차는 `[tokens.car, tokens.carAlt]`, 집 벽은 `pickBuildingColor()` 유지. 하드코딩 색이 남아 있으면 토큰으로 교체.
- **D7 회귀 확인**: R1 완료 기준 11~15(되돌리기·차량·겹침·30획)를 새 규칙에서 다시 확인.
- 결과: `team/round-02/dev.md`(변경 파일, 완료 표, 알려진 문제, 다른 역할에 요청).

## 4. design 작업
수정 파일: `tokens.js`, `styles.css`, `materials.js`만. 기존 export 이름은 지우거나 바꾸지 않는다(값 변경·새 이름 추가만).

- **G1 단색 명암 사다리** (`tokens.js`): 색상(hue)은 파랑 210~225° 한 계열, 채도 낮게. 아래 **밝기 순서와 간격**을 지킨다(값은 HSL L 기준 목표, ±3 허용).

  | 키 | 목표 L | 의도 |
  |---|---|---|
  | `road` | 98 | 가장 밝은 흰 |
  | 집 벽(`buildingPalette` 2~3색) | 94~97 | 흰~아주 옅은 파랑 |
  | `bg` / `ground` | 82~85 | 옅은 파랑 바닥 (벽·도로와 **L 10 이상** 차이) |
  | `park` | 76 | 바닥보다 한 단계 진하게 |
  | `water` | 68 | |
  | `roofFlat`(신규) | 60 | 평지붕은 가볍게 |
  | `roadEdge` | 55 | 도로 윤곽 |
  | `carAlt` | 55 | 흰 도로 위에서 보이게(흰 차 금지) |
  | `treeAlt` / `tree` | 48 / 40 | 나무는 바닥보다 L 35 이상 어둡게 |
  | `roof` | 34 | 박공 지붕 진한 파랑 |
  | `car` / `trunk` | 24 | 남색 |
  | `accent` / `ink` | UI 유지 | UI 파랑·남색 |
  | `deny` | 유지 | 유일한 비파랑 색, 불가 표시 전용 |

  - `buildingPalette`는 흰~옅은 파랑 2~3색으로 교체(배열 길이는 바뀌어도 됨, `buildingMix.weights` 길이 맞춤). `building`, `buildingPointA/B`도 같은 계열 값으로.
  - `shadow`도 바닥보다 L 6~8 어두운 파랑.
- **G2 벽이 보이게** (`materials.js`): `propShade`로 옆면이 바닥과 구분되게. 기준: 가장 어두운 벽 옆면도 바닥보다 L 8 이상 밝다(필요하면 `base`↑·`sideX` 조정). 흰 벽 위아래 면의 명암 차는 유지해 입체가 보이게.
- **G3 수치·문구** (`tokens.js`): 5장 계약대로 추가/변경. `CAMERA_FRUSTUM` 11 → **약 15**, `ZOOM_WHEEL_FACTOR` 약 1.12.
- **G4 CSS** (`styles.css`): `--color-*`를 새 값으로 미러링(+ `--color-roof-flat`, `--color-snap-dot`). `.draw-count` 스타일(작은 흰 알약 + 남색 숫자, 포인터 오른쪽 위, 6/6 초과 시 `.is-over`는 deny 테두리). 토스트·HUD가 새 바닥 위에서 읽히는지 확인.
- 결과: `team/round-02/design.md`(명암 표: 키·hex·L값·용도).

## 5. 토큰 계약 (dev는 기본값과 함께 읽음)
```js
// tokens 객체 (0xRRGGBB): 값 변경 bg ground road roadEdge building buildingPointA buildingPointB roof car carAlt tree treeAlt trunk water park shadow
tokens.roofFlat   // 신규, 평지붕
tokens.snapDot    // 신규, 시작 가능 점·칸 눈금 (기본 = tokens.accent)
export const buildingPalette = [/* 0xRRGGBB × 2~3, 흰~옅은 파랑 */];

export const MAX_CELLS = 6;            // 값만 변경 (3 → 6)
export const ANGLE_STEP_DEG = 45;      // 유지
export const CAMERA_FRUSTUM = 15;      // 값만 변경
export const ZOOM_WHEEL_FACTOR = 1.12; // 신규, 휠 1틱 배율

export const roadDraw = {              // R1 키는 남겨 두고 아래 추가
  maxCells: 6, minCells: 1,
  startSnapRadius: CELL_L * 0.45,      // 칸 점에 붙는 반경
  hoverDotRange: CELL_L * 1.5,         // 대기 중 점 표시 범위
  previewOpacity: 0.5,
  tickRadius: CELL_L * 0.06,           // 칸 눈금 점 반지름
  overFlashMs: 600,                    // 잘린 끝 빨간 링 시간
};

copy.denyStartOffRoad // "기존 도로 위의 점에서 시작해요"
copy.denyTooLong      // "한 번에 6칸까지 그을 수 있어요"
copy.denyOverlap      // 유지
copy.denyOffGrid      // "칸 점이 아닌 곳에서는 교차할 수 없어요"
copy.emptyHint        // "드래그해서 첫 도로를 그어요"
copy.hintAfterFirst   // "이제 도로 위의 점에서 이어 그어요"
```
DOM: `<span id="draw-count" class="draw-count" hidden>` (dev가 `#hud` 안에 추가, design이 스타일). `.toast-fail` 계약은 R1 그대로.

## 6. test 체크리스트 (화면에서 확인)
**도로 규칙**
1. 첫 도로는 빈 곳 어디서든 시작된다. 두 번째부터 빈 곳에서 드래그하면 도로가 생기지 않고 "기존 도로 위의 점에서…" 문구가 뜬다.
2. 어느 방향으로 끌어도 도로는 가로·세로·대각 8방향 중 하나로만 생긴다.
3. 도로 길이는 항상 정수 칸(대각은 칸 점에서 칸 점까지). 끝점이 다른 도로의 칸 점과 정확히 맞는다.
4. 6칸보다 길게 끌면 **매번** 6칸 도로가 생기고 문구가 뜬다(3회 반복해 결과가 같아야 함). 잘린 끝에 빨간 링이 잠깐 보인다.
5. 도로 끝점·몸통의 칸 점에서 시작하면 이어진다(직선·ㄱ·T). 가로지르면 십자 교차로가 생기고 틈·테두리 비침이 없다.
6. 대각 두 개를 반 칸 위치에서 엇갈리게 그으면 빨간 미리보기 + 이유 문구, 도로는 안 생긴다. 같은 선 위로 겹치기도 같다.

**신호**
7. 도로 근처에 마우스를 올리면 시작 가능한 점들이 보이고, 잡힐 점에 링이 있다.
8. 드래그 중 미리보기에 칸마다 눈금 점과 `n / 6`이 보인다. 7칸 이상으로 끌면 미리보기 끝이 빨갛게 바뀐다. (도구로 드래그 중 화면을 못 보면 "보류"로 표기)

**외관**
9. 화면에 파랑·흰 말고 다른 색이 없다(불가 빨강만 예외). 집·나무·도로·바닥이 흑백 캡처로 봐도 구분된다.
10. 지붕만 떠 보이는 집이 없다. 줌인해서 모든 집의 벽 옆면이 바닥과 구분된다.
11. 흰 도로 위의 차가 잘 보인다.

**카메라·회귀**
12. 첫 화면 배율이 R1보다 멀어, 도로 하나가 화면 폭의 1/4 이하다. 휠 한 틱마다 줌 양이 눈에 띄게 같다(5틱 아웃 → 5틱 인으로 거의 원래 배율).
13. 그리는 중 화면이 저절로 움직이지 않는다.
14. 도로 8개(교차 포함) → Z 연타로 전부 삭제 → 빈 화면 안내 복귀 → 다시 첫 도로가 빈 곳에서 시작된다. Shift+Z 잔상·유령 차·집 겹침 없음. 콘솔 오류 0.

평가: `team/round-02/test.md`(8항목 점수 + R1 대비 + 위 14개 통과/실패/보류 표).

## 7. 범위 밖
- 곡선 도로, 꺾임 둥글리기, 폴리라인 한 번에 그리기, 도로 삭제·지우개.
- 차량 교차로 회전·경로 탐색·신호(R3 검토).
- 그림자·조명 재조정, 주택 3종째, 특별 오브젝트·업그레이드용 다른 푸른 계열 색.
- 목표·점수·수집·저장, 우상단 메뉴 기능, 카메라 각도·회전.
- README / MOTION.md 정리.

---
## ⚠ 사용자 추가 지시 (2026-12-01, 위 내용보다 우선)
1. **격자 표시**: 격자(칸 점·칸 선)는 **도로를 설계할 때(드래그 중)만** 보인다. 평소에는 숨긴다. 드래그 시작 시 부드럽게 나타나고 끝나면 사라진다.
2. **격자 정합**: 도로는 격자 칸에 맞게만 설치된다. 칸 점이 아닌 곳(칸 한가운데 등)에서 대각선끼리 교차하는 경우는 **거부**(빨간 표시 + `copy.denyOffGrid` 안내) — 디렉터 안(A) 확정.
3. **색**: **배경(바닥)은 흰색**, **도로는 약간 회색**(옅은 중성 회색, 흰 배경과 확실히 구분되게). 위 밝기 표의 "바닥 82~85 / 도로 98"은 폐기. 집·나무·차 등 나머지 오브젝트는 파랑·흰 단색 계열 유지, 흰 배경과 흰 벽이 구분되도록 벽은 옅은 파랑 기 또는 윤곽/옆면 명암으로 처리.
