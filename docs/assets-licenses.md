# BlueCity 외부 애셋 · 라이선스 표

통합 PR#3(`cursor/integrate-ui-into-mvp-1d43`, #2 베이스 + #1 UI)에 PR#4 무료 애셋을 흡수했습니다. 라이선스가 명확한 무료 애셋만 벤더링·적용하며, 참고 게임 복제 에셋은 사용하지 않습니다. 수용 정책은 [`docs/assets-license.md`](./assets-license.md)를 따릅니다.

## 라이선스 요약

| 애셋 | 출처 | 라이선스 | 상업 사용 | 저장 경로 | 사용 범위 |
|---|---|---|---|---|---|
| City Kit (Suburban) 건물/나무 GLB | [Kenney](https://kenney.nl/assets/city-kit-suburban) / [OpenGameArt](https://opengameart.org/content/city-kit-suburban) | **CC0 1.0** | 허용 (고지 불필요, 크레딧 권장) | `assets/models/house/`, `shop/`, `tree-small/`, `tree-large/` (+ 각 `Textures/colormap.png`) | HUD `model-viewer` 미리보기 · 향후 3D 확장용 벤더 |
| City Kit (Commercial) 타워 GLB | [Kenney](https://kenney.nl/assets/city-kit-commercial) / [OpenGameArt](https://opengameart.org/content/city-kit-commercial) | **CC0 1.0** | 허용 | `assets/models/tower/building-tower.glb` (`building-skyscraper-a`) + colormap | HUD/확장용 벤더 · 캔버스 tower 타입 색상 매핑 |
| Car Kit sedan GLB | [Kenney](https://kenney.nl/assets/car-kit) / [OpenGameArt](https://opengameart.org/content/car-kit) | **CC0 1.0** | 허용 | `assets/models/car/car-sedan.glb` + car colormap | HUD `model-viewer` 미리보기 |
| Kenney colormap PNG | 위 City/Car Kit 동봉 텍스처 | **CC0 1.0** | 허용 | `assets/textures/kenney-colormap.png`, `kenney-car-colormap.png` | HUD 스와치 · 로우폴리 팔레트 참고 |
| Lucide UI 아이콘 SVG | [Lucide](https://lucide.dev) (`undo-2`, `save`, `folder-open`, `trash`, `building`, `tree-deciduous`, `car`, `map`) | **ISC** (상업 사용 가능, 고지 유지) | 허용 | `assets/icons/*.svg` | HUD 버튼·애셋 라벨 아이콘 |
| 단색 플랫 텍스처 PNG | BlueCity 프로젝트 자체 생성 (UI#1 토큰 색) | 프로젝트 원작 | 허용 | `assets/textures/flat-*.png` | 캔버스 아이소메트릭 건물/도로/나무 면 채우기 · HUD 스와치 |

원문 라이선스 사본: `assets/licenses/`

- `kenney-city-kit-suburban-License.txt`
- `kenney-city-kit-commercial-License.txt`
- `kenney-car-kit-License.txt`
- `lucide-ISC.txt`
- `CC0-1.0-legalcode.txt`

## 적용 방식

1. **UI#1 톤 유지** — `styles.css`에 PR#1 파랑 토큰(`--ui-blue-*`, `--ui-bg` 등) 적용. HUD를 밝은 파랑 패널로 재스타일.
2. **아이콘** — Undo/저장/불러오기/초기화 버튼과 애셋 라벨에 Lucide SVG 사용.
3. **GLB** — 정적 서버에서 `model-viewer`로 주택·나무·자동차 미리보기. Blender MCP 미사용.
4. **플랫 텍스처** — 캔버스 2D 아이소메트릭 프리즘 건물 top면/도로/나무 잎에 `flat-*.png` 패턴 적용. 건물 타입 색은 UI#1 `--asset-house/office/market`와 동일.
5. **미적용** — 전체 Kenney 팩 대량 복제 금지 방침에 따라 필요 GLB만 선별 벤더링.

## 검증 체크리스트

- [ ] `assets/models/*.glb` 6개 존재
- [ ] `assets/icons/*.svg` HUD에 로드
- [ ] `docs/assets-licenses.md` 출처·라이선스·경로 일치
- [ ] `npm test` PASS
- [ ] 브라우저에서 HUD 미리보기·아이소메트릭 건물 렌더 확인
