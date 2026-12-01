# Round 01 — design-b 결과

담당 파일: `styles.css`, `materials.js` (다른 파일 수정 없음)

## 변경 내용

### styles.css
- `:root` 색 변수를 design-a의 확정 팔레트(tokens.js)와 1:1로 맞춤. 새 변수 `--color-ground`, `--color-deny`, `--color-roof`, `--color-trunk`, `--color-tree-alt`, `--color-car-alt`, `--color-building-palette-1..5`, `--color-world-shadow`.
- UI 전용 변수 추가(파랑·흰·남색만): `--color-accent-soft`, `--color-ink-soft`, `--color-panel`(흰 0.92), `--color-panel-line`.
- `--snap-angle` → `--snap-assist-step: 45deg`, `--snap-assist-magnet: 6deg`. `--deny-feedback: deny-edge`, `--deny-color: var(--color-deny)`. `--copy-empty-hint`는 새 문구로 바꿈. 새 모션 토큰 `--motion-toast-in 160ms` / `--motion-toast-out 140ms`(reduced-motion 표에도 넣음).
- HUD 제목: 흰 패널 위에 남색 글자와 작은 파랑 사각 마크. 땅색(#e4dfcf) 위에서도 잘 읽힘.
- 빈 화면 안내·카메라 안내: 흰 알약 패널과 남색 글자. 펄스는 글자색만 남색↔파랑으로 바꾸고 패널은 투명해지지 않게 해서 가독성을 지킴.
- `.toast-fail`(새로 만듦): 화면 아래 가운데, 한 줄, 흰 알약, 남색 600 글자, 왼쪽에 `--color-deny` 점 하나. 들어올 때 `is-in`으로 6px 위로 올라오며 나타남(바운스·글로우 없음). `[hidden]`일 때는 `display:none !important`.
- `.deny-flash`: 화면 전체 파랑 덮기를 없애고, 가장자리에 3px deny 테두리와 옅은 안쪽 비네트를 둠(최대 불투명도 0.5).
- `.hud-corner`: 스타일은 남겨 두고(R2에 다시 씀) 배경만 흰 패널과 파랑 계열로 정리.

### materials.js
- `mapMat`, `propMat` 이름과 시그니처는 그대로. 새 export로 `propShade`(설정값)를 추가함.
- 원인: 지금 조명(ambient 1.0, three r170)에서는 Lambert 재질이 대략 color/π로 계산됨. 그래서 소품이 팔레트 밝기의 35~50% 정도로 나왔음(노랑 집이 겨자색으로, 나무가 아주 짙게 보이던 문제).
- 바꾼 점: `propMat`이 `onBeforeCompile`로 면의 월드 법선에 따라 셰이드를 곱함. 윗면은 1.00(팔레트 원색 그대로), +X 옆면은 0.90, +Z 옆면과 나머지 면은 0.82. 재질 종류(Lambert)와 flatShading은 그대로이고 조명은 건드리지 않음. 모든 소품이 셰이더 프로그램 하나를 같이 씀(cache key 고정).
- R2에서 조명을 다시 맞출 때 `propShade.normalize = false`로 두면, 조명 결과에 셰이드만 곱하는 방식으로 바뀜.
- 브라우저 확인: 노랑 #f2be45과 코랄 #ef8466이 원색으로 보이고 윗면과 옆면이 구분됨. 콘솔 오류 없음.

## plan 항목별 완료 여부
| 항목 | 상태 | 비고 |
|---|---|---|
| D-B1 UI 색 정리 | 완료 | HUD 제목, 빈 화면 안내, 카메라 안내 모두 파랑·흰·남색 |
| D-B2 이유 토스트 | 완료 | `.toast-fail`, `.is-in`, `[hidden]`. 브라우저에서 DOM을 임시로 넣어 확인함(파일 수정 없음) |
| D-B3 `.deny-flash` | 완료 | 가장자리 deny 테두리와 비네트. 화면 전체가 번쩍이지 않음 |
| D-B4 CSS 변수 미러 | 완료 | design-a 최종표와 전부 일치 |
| D-B5 재질 | 완료 | Lambert와 flatShading 유지, 면별 셰이드 + 밝기 정규화 |
| `#hud-menu` 스타일 유지 | 완료 | 지우지 않음 |

## design-a와 맞춘 색 (최종)
bg/ground #e4dfcf · road #faf7f0 · roadEdge #8f8676 · shadow #c9c1ad · tree #4f8f55 · treeAlt #79a95a · trunk #7d5f45 · park #b5d08f · water #6fc0cc · roof #4b4a52 · car #233a6e · carAlt #e3a83a · accent #1e6fff · **ink #14284b**(design-b가 제안하고 design-a가 채택: #1a2b3c 슬레이트 → 남색) · deny #f0243f · buildingPalette #f2be45 #ef8466 #c24a3a #4a7bd6 #f3eddd.

## 다른 역할에 요청
- **dev-a (index.html / main.js)**: `<p id="toast-fail" class="toast-fail" role="status" hidden></p>`를 `#hud` 안에 추가해 주세요. 확인한 시점에는 아직 없었습니다.
- **dev-a (main.js)**: 지금 `clearToast` 쪽 코드는 `hidden = true`와 `is-in` 제거를 동시에 해서 퇴장 모션이 보이지 않습니다. `is-in`을 먼저 빼고 `--motion-toast-out`(140ms)이 지난 뒤 `hidden`을 켜 주세요. 등장할 때는 `hidden` 해제 → 다음 프레임에 `is-in` 추가 순서로 해 주세요.
- **dev-a**: 브라우저에서 보니 세로로 그은 두 번째 도로가 생기지 않았습니다(작업 중일 수 있어 참고만 해 주세요).
- **dev-b**: 테스트 화면에서 집이 도로 면에 겹쳐 생겼습니다(plan B3 대상).
- **디렉터 (R2)**: 조명을 다시 맞출 때 `materials.js`의 `propShade.normalize`를 false로 바꾸고 함께 조정해야 합니다.
