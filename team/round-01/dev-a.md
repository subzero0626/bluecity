# Round 01 — dev-a 결과 (도로 규칙 · 교차로 · 피드백 · 카메라)

## 구현 현황 (plan 2장 dev-a 항목별)

| 항목 | 상태 | 내용 |
|---|---|---|
| A1 자유 각도 + 보조 스냅 + 연속 길이 | 완료 | `snap.js` `snapStroke()`. 원래 각도를 쓰되 45° 배수에서 `assistMagnetDeg` 안이면 붙고, Shift를 누르면 `assistStepDeg` 단위로 고정(드래그 중 Shift를 누르거나 떼면 바로 다시 계산). 길이는 연속값이고 `maxLen`을 넘으면 거기서 자르고 `overLimit`. 반환값에 `status: ok/tooShort/overLimit/overlap`, `attach`, `attachSegment` 포함. 칸 반올림, `MAX_CELLS`, `CELL_DIAG` 규칙은 뺐음 |
| A2 어디서든 시작·끝 연결 | 완료 | `resolveStrokeStart`: 끝점 → 몸통 → 자유 순서이고 null은 반환하지 않음. 끝도 같은 규칙(연결이 각도보다 우선). 단, 시작점이 놓인 도로 자신에는 다시 붙지 않음. 거의 평행한 겹침(`parallelRejectDeg` 미만이고 도로 폭 안에서 반 폭 넘게 나란함)은 `overlap`. 같은 방향으로 끝점에서 연장하는 건 겹침이 아님 |
| A3 교차로 | 완료 | 커밋할 때 `segmentCrossings()`로 교점을 구해 `seg.crossings`에 넣고, 끝점·교점마다 이음 디스크를 둠. 이음 디스크를 채움 디스크와 테두리 디스크 두 겹으로 바꾸고 높이를 리본 채움·테두리 윗면과 맞춤 → 모든 채움이 모든 테두리보다 위. 교차로 안에 테두리가 비치지 않고, ㄱ자·막다른 끝의 바깥 테두리가 둥글게 이어짐(`road-batch.js`) |
| A4 도로 쪽 되돌리기 정합성 | 완료 | 이음 디스크 참조 카운트(`_jointByKey` 안의 `refs`, `seg._jointKeys`). `detachSegment`는 선분 목록, 리본, 진행 중인 팝 애니메이션, 이음 디스크(0이 되면 해제), 프록시 메시(비운 뒤 장면에서 제거)를 모두 정리. `attachSegment`는 그 반대. `promoteToBatch`는 장면에 없는 선분이면 무시. 해제한 이음 디스크의 팝 애니메이션도 지워서, 재사용된 인스턴스를 덮어쓰지 않게 함 |
| A5 드래그 피드백 | 완료 | 미리보기는 매번 새로 만들지 않고 고정 메시를 크기만 바꿔 씀. 도로보다 0.05 위에 그리고, 불투명도는 채움 0.5·테두리 0.9. 드래그 시작부터 길이 0.05 이상이면 늘 보임. 정상은 accent, overlap이면 전체가 deny, overLimit이면 끝 디스크만 deny. 연결점 하이라이트(링 + 점, accent)는 마우스를 올렸을 때와 드래그 중 시작·끝이 붙었을 때 보임. `#toast-fail` 추가: 상태가 overlap/overLimit로 바뀔 때와 overlap에서 손을 뗄 때 이유 한 줄을 1.5초 동안 표시. Esc를 누르면 토스트가 먼저 닫힘(기존 순서 유지). `#hud-menu`는 제거했고 `wireHud`도 삭제 |
| A6 카메라 편의 | 완료 | `pan-camera.js`에 `isSuspended` 추가. 그리는 동안에는 이동 범위 제한과 관성을 끔. 손을 대지 않은 상태에서 범위를 벗어나면 순간이동하지 않고 감쇠(반감기 160ms)로 천천히 들여옴. 줌 피벗의 강제 제한도 없앰. 줌 한계는 `ZOOM_MAX` 토큰을 그대로 읽음. 오프셋·투영·각도는 바꾸지 않음 |
| A7 커밋 흐름 | 완료 | `roads.commit` → `placer.displaceAlong(seg)` → `cars.onRoadAdded`(배열이 아니면 길이 차이로 대체) → `fillBesideSegment` → `history.pushStroke(seg, placed, newCars, displaced)` |
| A8 선분 데이터 계약 | 완료 | `start, end, angle(rad), length, mid, angleY, mesh, batchIds, cells=max(1,round(len/CELL_L)), diagonal(45° 홀수 배수 ±0.5°), crossings` |

## 변경 파일
`snap.js`(전면 교체), `roads.js`, `road-batch.js`, `main.js`, `index.html`, `pan-camera.js`

- `snap.js` export 변경: `snapSegment`, `snapSegmentWithConnect`, `attachmentPoints`, `nearestAttachment`, `snapLength`를 삭제하고 `RD`, `snapStroke`, `isCommittable`, `resolveStrokeStart`, `findAttach`, `closestOnSegment`, `nearestRoadHit`, `overlapsExisting`, `segmentCrossings`, `assistAngleRad`, `snapAngleRad`, `isDiagonalAngle`, `midpoint`를 둠. 지금은 main.js와 roads.js만 import함
- 새 토큰은 모두 기본값을 두고 읽음(`T.roadDraw`, `tokens.deny`, `T.copy?.denyOverlap/denyTooLong`)

## 확인한 것
- 모든 파일 `node --check` 통과
- 브라우저(127.0.0.1:8080): 비스듬한 도로, 가로지르기(십자 교차로, 이음새 없음), 끝점에서 꺾어 연장, 연결점 하이라이트 표시. Z 3회로 완전히 비워짐(캡 잔상·차·소품 없음, 빈 화면 안내 다시 표시). Shift+Z 3회로 그대로 복원. 기존 도로 위로 평행하게 그으면 도로가 생기지 않고 "기존 도로와 너무 겹쳐요" 토스트가 뜸. 콘솔 오류 0
- Node 단위 확인: 연장 ok, 평행 겹침 overlap, 교차 ok + 교점, 20° ok, 긴 드래그 overLimit(43.75에서 잘림), T자 body attach, 짧은 클릭 tooShort

## 알려진 문제 / 미확인
- 30획 이상 스트레스 테스트, 예각(약 20°) 교차를 확대해서 보는 확인, Shift 고정 체감은 브라우저에서 직접 해 보지 못함(도구 드래그는 순간 이동이라 드래그 중 미리보기·최대 길이 토스트도 눈으로는 확인 못 함)
- 교차로는 시각적인 처리만 함(선분을 실제로 나누지는 않음 — 범위 밖). 차량이 교차로에서 방향을 바꾸지 않음
- 몸통에 붙는 끝점은 포인터에서 가장 가까운 중심선 점. 아주 얕은 각도에서는 끝이 기대보다 앞뒤로 조금 밀려 보일 수 있음
- 빈 맵에서 Z로 다 지우면 카메라가 빈 맵 범위(±2L)로 천천히 돌아옴(순간이동은 아님)
- 장면 오른쪽에 흰 벽 + 짙은 지붕인 집이 반투명처럼 보이는 경우가 있었음 — 팔레트 색인지 등장 연출이 남은 것인지 dev-b·디자인 확인 필요

## 다른 역할에 요청
- design-a: `roadDraw`, `copy.denyOverlap`, `copy.denyTooLong`, `tokens.deny` 값을 정해 주세요(지금은 코드 기본값으로 동작). `snapRadius`(0.35L)가 도로 반폭(0.275L)보다 조금 넓어서 도로 바로 옆 빈 곳에서 시작해도 도로에 붙습니다. 테스터 반응을 보고 조정해 주세요
- design-b: 연결점 하이라이트(링 + 점, accent, 반경 약 0.58×도로 반폭)와 미리보기 불투명도(채움 0.5·테두리 0.9)에 관한 스타일 의견이 있으면 토큰으로 주세요(예: `roadDraw.previewOpacity`, `markerRadius`)
- 테스터: 드래그 중 최대 길이를 넘을 때 끝이 빨갛게 바뀌고 토스트가 뜨는지, Shift 고정, 예각 교차 확대를 꼭 봐 주세요
