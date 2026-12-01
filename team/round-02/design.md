# Round 02 design 결과

수정 파일: `tokens.js`, `styles.css`, `materials.js` (기존 export 삭제·개명 없음, `node --check` 통과)

## 팔레트 (사용자 지시: 바닥 흰색, 도로 옅은 회색)
| 토큰 | hex | 용도 |
|---|---|---|
| bg / ground | #ffffff | 바닥 |
| road | #d9dce1 | 도로 면(중성 회색) |
| roadEdge | #a2a7af | 도로 윤곽(회색) |
| buildingPalette | #eaf1fc / #dce8fa / #cddff6 | 집 벽(흰~옅은 파랑), weights .34/.36/.30 |
| building / PointA / PointB | #cddff6 / #dce8fa / #eaf1fc | 레거시 |
| roof | #3b5f9c | 박공 지붕 |
| roofFlat (신규) | #7094c8 | 평지붕 |
| car / carAlt | #1b2f5e / #5686cc | 차(회색 도로 위에서 보임) |
| tree / treeAlt / trunk | #41679f / #6d8fbe / #1f3555 | 나무 |
| water / park | #9dbde6 / #c6d8f0 | 물 / 공원 |
| shadow | #dde4ef | 그림자 |
| snapDot (신규) | #1e6fff | 시작 가능 점·칸 눈금 |
| gridDot / gridLine / gridFadeMs (신규) | #8fa6c8 / #e3e9f2 / 160 | 격자 점·선·페이드. `tokens.*`와 named export 둘 다, `gridStyle` 객체에 dotRadius(0.04L)·dotOpacity .9·lineOpacity .7 |
| accent / ink / deny | 유지 | UI 파랑·남색 / 유일한 빨강 |

## 항목별
- 흰 바닥 + 회색 도로 + 회색 윤곽: 완료
- 파랑·흰 오브젝트 명암: 완료 (경고 빨강만 예외)
- 벽 가시성: propShade base .82→.72, top .18→.28, sideX .08→.10 (옆면이 흰 바닥보다 확실히 어두움). 화면 확인은 못 함(보류)
- 격자 토큰: 완료
- roofFlat, snapDot, copy(denyStartOffRoad·denyOffGrid·hintAfterFirst, denyTooLong·emptyHint 문구 갱신): 완료
- 수치: MAX_CELLS 6, CAMERA_FRUSTUM 15, ZOOM_WHEEL_FACTOR 1.12, roadDraw(maxCells 등 신규 키 6개): 완료
- styles.css: 변수 새 색 반영, `--color-roof-flat/snap-dot/grid-*`, `--grid-fade`, `.draw-count`(+`.is-over`, `[hidden]`): 완료. 위치는 dev가 left/top을 지정(기본 translate(14px,-26px))

## 다른 역할에 요청
- dev: 흰 바닥이라 `roads.js`의 미리보기 accent 외곽/흰 fill(`tokens.accent`/`tokens.road`)이 회색 도로와 달라 보일 수 있음 — 미리보기 fill은 `tokens.road`+opacity 권장. 격자는 `tokens.gridDot/gridLine/gridFadeMs`(또는 `gridStyle`)로 읽기. 하드코딩 색 있으면 토큰 교체. 
- test: 흰 벽 집·흰 바닥 구분, 회색 도로 위 차 가시성 확인.
