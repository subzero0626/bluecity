# Blue City UI 토큰 (기능 MVP 통합)

PR #1(파랑 UI 프로토타입)의 토큰·피드백·진행 표현을 PR #2(도로 드래그 MVP)에 이식한 기준입니다.

## UI(파랑 중심)

- `--ui-blue-900: #0d2a66`
- `--ui-blue-700: #1c4dc0`
- `--ui-blue-500: #2d6bff`
- `--ui-blue-300: #7ea9ff`
- `--ui-bg: #f3f7ff`
- `--ui-surface: #ffffff`
- `--ui-border: #c7d7ff`
- `--ui-text: #0d1f45`
- `--ui-muted: #5c6f97`

## 피드백 규약

- 상태줄 `#status` + 클래스 `is-ok` / `is-err` / `is-info`
- 토스트 `#toast` (성공/실패/정보, ~1.8s)
- 저장 상태 `#saveStatus` (성공 초록 / 실패 빨강)

## 모드·진행 표현

- 모드칩 `#modeChip`: 도로 그리기 / 도로 드래그 중 / 카메라 이동
- 진행바: 도로·건물·교차로 각각 `N / 목표` + 트랙 채움
- 목표 달성 시 진행행·목표 문구에 `is-complete`

## 월드 오브젝트 색 (절차형)

- house `#ef8a5a` · tower `#7f8cff` · shop `#ffd166`

외부 에셋 수용은 `docs/assets-license.md`를 따릅니다.
