# Round 01 — design-a 결과 (`tokens.js`)

수정 파일: `tokens.js` 한 개. 기존 export는 하나도 지우거나 이름을 바꾸지 않았습니다. `node --check tokens.js` 통과.

## 1. 적용한 팔레트

명도 계층(밝은 순): 도로 > 땅 > 공원 > 물·건물 > 나무 > 도로 테두리 > 지붕·차·남색.
파랑은 UI(accent·ink)와 건물 포인트 1색에만 씁니다. 빨강 계열 경고색(deny)은 불가 표시에만 씁니다.

| 토큰 | hex | 용도 | 의도 |
|---|---|---|---|
| `tokens.bg` / `ground` | `#e4dfcf` | 화면 배경·바닥면 | 채도 낮은 따뜻한 모래 회녹. 순백("빈 문서")을 "땅"으로 바꿈 |
| `tokens.road` | `#faf7f0` | 도로 면 | 따뜻한 회백. 땅보다 확실히 밝아 도로가 떠 보임 |
| `tokens.roadEdge` | `#8f8676` | 도로 테두리 | 진한 웜그레이. 도로 윤곽을 분명하게 함 |
| `tokens.shadow` | `#c9c1ad` | 그림자용(예비) | 땅 톤에 맞춘 웜 그림자 |
| `tokens.tree` | `#4f8f55` | 나무 수관 1 | 짙은 녹색 |
| `tokens.treeAlt` (신규) | `#79a95a` | 나무 수관 2 | 연둣빛 녹색. 숲이 단조롭지 않게 |
| `tokens.trunk` (신규) | `#7d5f45` | 나무 줄기 | 갈색 |
| `tokens.park` | `#b5d08f` | 공원 면 | 연녹. 땅과 구분되되 튀지 않게 |
| `tokens.water` | `#6fc0cc` | 물 면 | 청록~하늘. UI 파랑과 겹치지 않게 녹 쪽으로 기울임 |
| `tokens.roof` (신규) | `#4b4a52` | 집 지붕 | 짙은 중립 1색. 몸체 색끼리 경쟁하지 않게 묶어 줌 |
| `tokens.building` | `#4a7bd6` | 건물 파랑(= 팔레트 4번) | cars.js 두 번째 차색으로도 쓰임 |
| `tokens.buildingPointA` | `#ef8466` | 레거시 이름 유지(= 코랄) | 호환용 |
| `tokens.buildingPointB` | `#f2be45` | 레거시 이름 유지(= 노랑) | 호환용 |
| `tokens.car` | `#233a6e` | 차량 기본 | 남색 |
| `tokens.carAlt` (신규) | `#e3a83a` | 차량 보조색 | 머스터드. 흰 계열은 밝은 도로에서 안 보여서 바꿈 |
| `tokens.carWhite` | `#ffffff` | (유지) | |
| `tokens.accent` | `#1e6fff` | UI 파랑·정상 미리보기·연결점 | 유지 |
| `tokens.ink` | `#14284b` | UI 남색 글자 | design-b 제안을 받아 CSS와 같은 값으로 맞춤 |
| `tokens.deny` (신규) | `#f0243f` | 불가 미리보기·이유 표시 전용 | 선명한 빨강. 벽돌 빨강 `#c24a3a`보다 밝고 채도가 높아 구분됨 |

`buildingPalette` (신규, 가중치 `buildingMix.weights`):

| # | hex | 색 | 가중치 |
|---|---|---|---|
| 1 | `#f2be45` | 노랑 | 0.24 |
| 2 | `#ef8466` | 코랄 | 0.24 |
| 3 | `#c24a3a` | 벽돌 빨강 | 0.14 |
| 4 | `#4a7bd6` | 파랑 | 0.16 |
| 5 | `#f3eddd` | 크림 | 0.22 |

빨강과 파랑은 조금 적게 둬서 한 화면에서 진한 색이 겹치지 않게 했습니다. 크림은 화면을 쉬게 하는 중립색입니다.

## 2. plan 항목별 완료 여부

| 항목 | 상태 | 내용 |
|---|---|---|
| D-A1 땅과 도로 | 완료 | bg/ground `#e4dfcf`, road `#faf7f0`, roadEdge `#8f8676`. 브라우저에서 땅↔도로 구분이 분명한 것을 확인 |
| D-A2 자연·건물 | 완료 | tree·treeAlt·trunk·park·water·roof·car·carAlt |
| D-A3 건물 팔레트 | 완료 | `buildingPalette` 5색. `pickBuildingColor()`는 이름·시그니처(인자 없음 → 0xRRGGBB)를 그대로 두고 내부만 팔레트 가중 추첨으로 바꿈. 같은 색 연속은 `buildingMix.runMax`(2) 이하(2만 회 시뮬레이션에서 최대 연속 2 확인). `resetBuildingMixRun()` 유지. `tokens.building`은 팔레트 파랑 |
| D-A4 경고색 | 완료 | `tokens.deny = #f0243f`. 기존 `deny` export는 `{ feedback: "deny-color", color: tokens.deny }`로 값만 바꿈 |
| D-A5 수치 | 완료 | `roadDraw`, `houseVariants`를 4-2장 키·값 그대로 추가. `ZOOM_MAX` 22 → 32. `ANGLE_STEP_DEG`·`MAX_CELLS` 등 기존 export 유지 |
| D-A6 문구 | 완료 | `copy.denyOverlap` "기존 도로와 너무 겹쳐요", `copy.denyTooLong` "한 번에 그을 수 있는 최대 길이예요", `emptyHint` → "어디서든 드래그해서 도로를 그어요" |
| design.md 공유 | 완료 | 초안을 공유하고, design-b 제안(ink 남색)을 반영해 최종표를 다시 올림 |

## 3. 다른 역할에 요청

- **dev-b (shapes.js / props.js)**: 집 지붕을 `tokens.roof`로, 나무 줄기를 `tokens.trunk`, 수관을 `tokens.tree`/`tokens.treeAlt`로 바꿔 주세요. 지금은 수관·줄기가 한 색이고 지붕이 몸체색이라 새 팔레트의 효과가 절반만 납니다.
- **dev-b (cars.js)**: 차량 색 배열 `[tokens.car, tokens.building]`을 `[tokens.car, tokens.carAlt]`로 바꿔 주세요(4-1 방식, 기본값 포함). 파랑 차가 파랑 집과 섞여 보입니다.
- **dev-a (roads.js / main.js)**: 불가 미리보기와 이유 표시에 `tokens.deny`를 써 주세요. `main.js` 주석 "Accent-only deny — no red"는 R1에서 원칙이 바뀌었습니다.
- **design-b (materials.js)**: 브라우저에서 노랑 집 `#f2be45`가 짙은 겨자색(약 `#9a7a2a`)으로, 나무도 아주 짙게 보였습니다. 옆면을 어둡게 하는 배율을 원색의 0.75~0.85배 정도로 낮추면 팔레트 색이 살아날 것 같습니다(design.md에 남김).
- **디렉터**: `density.surfacePerStrokeMax` 주석의 "white map"은 이제 땅색 지도라는 뜻입니다. 값은 그대로 뒀습니다.
