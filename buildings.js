import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { mapMat, propMat } from "./materials.js";
import { CELL_L, ROAD_WIDTH, tokens } from "./tokens.js";
import { orderBuilding, orderRoad } from "./z-order.js";
import { castsShadow } from "./shadows.js";

/**
 * 건물 단계별 바리에이션.
 *  1단계(소형 주택) 6종 · 2단계(중형) 6종 · 3단계(대형) 4종
 * 치수는 모두 칸 길이 L 단위로 적고, 마지막에 CELL_L 배로 키운다.
 * 바닥 면적은 단계가 올라도 거의 같게 유지 → 같은 자리에서 높이만 올라간다.
 *
 * 사용자 확정 규칙 (2026-12-03):
 *  - 건물 전체가 파란색 한 가지 (tokens.buildingBlue). 면 명암만으로 형태를 읽는다.
 *  - 문·창문 없음. 층 구분(띠·슬래브) 없음. 매끈하게.
 *  - 덩어리가 맞붙는 곳은 둥글리지 않는다 → 쌓은 상자가 아니라 한 덩어리로 보이게.
 *
 * 만드는 법
 *  - 집(박공·외쪽·반원 지붕): 벽+지붕 단면 하나를 길게 뽑는다 → 벽과 지붕 사이 이음선이 없다.
 *  - 덩어리(mass): 둥근 평면을 위로 뽑고 윗모서리만 둥글린다. 아랫부분 둥근 곳은
 *    바닥이나 아래 덩어리 속에 묻혀서 맞붙는 자리는 각진 채로 붙는다.
 *  - 법선은 꺾임 각도 기준(toCreasedNormals): 둥근 곳은 매끈, 진짜 모서리는 또렷.
 */

const BLUE = tokens.buildingBlue ?? 0x4f82d9;
const CREASE = Math.PI / 5; // 이보다 크게 꺾이면 모서리, 작으면 매끈하게 잇는다
/** 모든 바깥 모서리의 둥글기 (L). 세로·가로·지붕 모서리가 전부 같은 값 → 모서리가 맞는다. */
const R = 0.035;
const HOUSE_B = R; // 단면을 뽑을 때 양 끝 둥글기

/* ───────────── 평면·단면 도형 ───────────── */

/**
 * 꼭짓점마다 둥글기(r)를 준 다각형. r = 0이면 각진 꼭짓점.
 * pts: [[x, y], ...] (반시계 방향)
 */
export function roundPoly(pts, radii) {
  const n = pts.length;
  const V = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const tin = [];
  const tout = [];
  for (let i = 0; i < n; i++) {
    const v = V[i];
    const p = V[(i - 1 + n) % n];
    const q = V[(i + 1) % n];
    const lp = v.distanceTo(p);
    const lq = v.distanceTo(q);
    const r = Math.min(radii[i] ?? 0, lp / 2, lq / 2);
    tin.push(v.clone().add(p.clone().sub(v).setLength(r)));
    tout.push(v.clone().add(q.clone().sub(v).setLength(r)));
  }
  const s = new THREE.Shape();
  s.moveTo(tout[0].x, tout[0].y);
  for (let k = 1; k <= n; k++) {
    const i = k % n;
    s.lineTo(tin[i].x, tin[i].y);
    if (tin[i].distanceTo(tout[i]) > 1e-6) s.quadraticCurveTo(V[i].x, V[i].y, tout[i].x, tout[i].y);
  }
  return s;
}

/** 둥근 직사각형 평면 (w = x 방향, d = z 방향). */
function rrect(w, d, r) {
  const a = w / 2;
  const b = d / 2;
  return roundPoly(
    [
      [-a, -b],
      [a, -b],
      [a, b],
      [-a, b],
    ],
    [r, r, r, r]
  );
}

function circle(r) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, 0, Math.PI * 2, false);
  return s;
}

/* ───────────── 부품 모음 ───────────── */

class Kit {
  constructor() {
    this.parts = [];
  }

  /**
   * 덩어리: 평면 shape를 y부터 높이 h만큼 위로 뽑는다. rt = 윗모서리 둥글기.
   * 아래쪽 둥근 부분은 y 아래로 묻힌다(바닥·아래 덩어리 속) → 맞붙는 곳은 각지게.
   * 위에 다른 덩어리를 얹을 때는 가장자리에서 rt 이상 안쪽에 둔다.
   */
  mass(shape, h, { x = 0, y = 0, z = 0, rt = 0.04, seg = 8 } = {}) {
    const bevel = rt > 0;
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: bevel ? h - rt : h,
      bevelEnabled: bevel,
      bevelThickness: rt,
      bevelSize: rt,
      bevelOffset: -rt, // 옆벽 = 평면 그대로, 윗면만 rt만큼 안쪽에서 둥글게
      bevelSegments: 5,
      curveSegments: seg,
    });
    g.rotateX(-Math.PI / 2); // 뽑는 방향 → 위(+y), 평면 y → -z
    g.translate(x, y, z);
    this.parts.push(g);
  }

  /**
   * 단면 shape(가로 = 폭, 세로 = 높이, 바닥은 y 아래로 HOUSE_B 묻힘)을 길이 len으로 뽑는다.
   * axis "x" = 길이 방향이 x, "z" = 길이 방향이 z.
   */
  prism(shape, len, { x = 0, y = 0, z = 0, axis = "x", b = HOUSE_B, seg = 8 } = {}) {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: len - 2 * b,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelOffset: -b,
      bevelSegments: 5,
      curveSegments: seg,
    });
    g.translate(0, 0, -(len - 2 * b) / 2);
    if (axis === "x") g.rotateY(Math.PI / 2);
    g.translate(x, y, z);
    this.parts.push(g);
  }

  /**
   * 한 덩어리 실루엣: 정면 윤곽(pts, 바닥 y = 0, 반시계)을 깊이 depth로 뽑는다.
   * 볼록한 모서리는 모두 R로 둥글게, 오목한 곳(덩어리가 맞붙는 안쪽)은 각지게.
   * 위층이 아래층과 앞·뒷면을 공유하므로 상자 두 개가 아니라 한 건물로 읽힌다.
   */
  profile(pts, depth, o = {}) {
    const n = pts.length;
    const P = pts.map(([x, y]) => [x, y <= 0 ? -HOUSE_B : y]);
    const radii = pts.map(([x, y], i) => {
      if (y <= 0) return 0;
      const [px, py] = pts[(i - 1 + n) % n];
      const [qx, qy] = pts[(i + 1) % n];
      const cross = (x - px) * (qy - y) - (y - py) * (qx - x);
      return cross > 0 ? R : 0; // 반시계: 왼쪽으로 꺾이면 볼록
    });
    this.prism(roundPoly(P, radii), depth, { axis: "z", ...o });
  }

  /** 박공집: 벽+지붕이 한 단면. */
  gableHouse(len, span, wallH, roofH, o = {}) {
    const a = span / 2;
    const sink = HOUSE_B;
    const shape = roundPoly(
      [
        [-a, -sink],
        [a, -sink],
        [a, wallH],
        [0, wallH + roofH],
        [-a, wallH],
      ],
      [0, 0, R, R, R]
    );
    this.prism(shape, len, o);
  }

  /** 외쪽 지붕 집: 한쪽 hLow, 반대쪽 hHigh. */
  shedHouse(len, span, hLow, hHigh, o = {}) {
    const a = span / 2;
    const shape = roundPoly(
      [
        [-a, -HOUSE_B],
        [a, -HOUSE_B],
        [a, hLow],
        [-a, hHigh],
      ],
      [0, 0, R, R]
    );
    this.prism(shape, len, o);
  }

  /** 반원 지붕 집: 벽 위에 반원이 매끈하게 이어진다. */
  barrelHouse(len, span, wallH, o = {}) {
    const a = span / 2;
    const s = new THREE.Shape();
    s.moveTo(-a, -HOUSE_B);
    s.lineTo(a, -HOUSE_B);
    s.lineTo(a, wallH);
    s.absarc(0, wallH, a, 0, Math.PI, false);
    s.lineTo(-a, -HOUSE_B);
    this.prism(s, len, { seg: 20, ...o });
  }

  /** 모임지붕(사각뿔). 몸체와 같은 크기로 딱 맞춰 얹는다(처마 없음). */
  hip(w, h, d, { x = 0, y = 0, z = 0 } = {}) {
    const g = new THREE.ConeGeometry(1, 1, 4, 1);
    g.rotateY(Math.PI / 4);
    g.scale(w / Math.SQRT2, h, d / Math.SQRT2);
    g.translate(x, y + h / 2, z);
    this.parts.push(g);
  }

  /** 하나로 병합 → 그룹. 바닥 중심이 원점이 되게 맞춘다. */
  build(color) {
    const list = [];
    const box = new THREE.Box3();
    for (const geo of this.parts) {
      let g = geo.index ? geo.toNonIndexed() : geo;
      if (g !== geo) geo.dispose();
      for (const k of Object.keys(g.attributes)) {
        if (k !== "position") g.deleteAttribute(k);
      }
      const c = toCreasedNormals(g, CREASE);
      if (c !== g) g.dispose();
      c.computeBoundingBox();
      // 바닥 아래로 묻힌 부분은 크기 계산에서 뺀다
      const bb = c.boundingBox.clone();
      bb.min.y = Math.max(bb.min.y, 0);
      box.union(bb);
      list.push(c);
    }
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    merged.translate(-cx, 0, -cz);
    merged.scale(CELL_L, CELL_L, CELL_L);
    const mat = propMat(color);
    mat.flatShading = false; // 둥근 곳이 매끈하게 이어지도록
    const group = new THREE.Group();
    group.add(castsShadow(new THREE.Mesh(merged, mat)));
    const halfW = ((box.max.x - box.min.x) / 2) * CELL_L;
    const halfD = ((box.max.z - box.min.z) / 2) * CELL_L;
    group.userData.halfW = halfW;
    group.userData.halfD = halfD;
    group.userData.height = box.max.y * CELL_L;
    group.userData.radius = Math.hypot(halfW, halfD);
    return group;
  }
}

/* ───────────── 1단계: 소형 주택 6종 ───────────── */

const TIER1 = [
  {
    id: "gable",
    name: "박공 기본",
    build(k) {
      k.gableHouse(0.42, 0.3, 0.26, 0.17);
    },
  },
  {
    id: "gable-chimney",
    name: "굴뚝 박공",
    build(k) {
      k.gableHouse(0.42, 0.3, 0.25, 0.17);
      // 용마루 한가운데에서 솟게 → 박공 쪽에서 봐도 지붕 꼭대기 위로 나온 굴뚝으로 읽힌다 ('홈'처럼 안 보임)
      k.mass(rrect(0.075, 0.075, 0.025), 0.36, { x: -0.07, y: 0.2, z: 0, rt: 0.02 }); // 용마루 위
    },
  },
  {
    id: "cross-gable",
    name: "ㄱ자 박공",
    build(k) {
      // 날개는 본채 용마루 선에서 끝나고(본채 지붕 속에 묻힘), 옆면은 본채 끝보다 안쪽
      // → 겹친 곳의 면·끝이 밖으로 드러나지 않는다
      k.gableHouse(0.46, 0.26, 0.24, 0.15, { z: -0.06 });
      k.gableHouse(0.27, 0.22, 0.24, 0.13, { x: 0.1, z: 0.075, axis: "z" });
    },
  },
  {
    id: "shed",
    name: "외쪽 지붕",
    build(k) {
      k.shedHouse(0.44, 0.32, 0.24, 0.4);
    },
  },
  {
    id: "barrel",
    name: "반원 지붕",
    build(k) {
      k.barrelHouse(0.44, 0.3, 0.17);
    },
  },
  {
    id: "gable-annex",
    name: "별채 딸린 박공",
    build(k) {
      k.gableHouse(0.32, 0.3, 0.28, 0.18, { x: -0.08, axis: "z" });
      k.gableHouse(0.22, 0.24, 0.16, 0.1, { x: 0.14 });
    },
  },
];

/* ───────────── 2단계: 중형 6종 ───────────── */

const TIER2 = [
  {
    id: "townhouse",
    name: "타운하우스",
    build(k) {
      k.gableHouse(0.34, 0.32, 0.56, 0.2, { axis: "z" });
    },
  },
  {
    id: "round-villa",
    name: "둥근 빌라",
    build(k) {
      k.mass(rrect(0.46, 0.36, 0.08), 0.58, { rt: 0.08 });
    },
  },
  {
    id: "stepped",
    name: "계단형",
    build(k) {
      // 아래 넓은 층 + 왼쪽 위로 올라간 층, 앞·뒤·왼쪽 면이 한 면으로 이어진다
      k.profile(
        [[-0.25, 0], [0.25, 0], [0.25, 0.32], [0.03, 0.32], [0.03, 0.62], [-0.25, 0.62]],
        0.38
      );
    },
  },
  {
    id: "hip-tower",
    name: "모임지붕 탑",
    build(k) {
      k.mass(rrect(0.34, 0.34, 0.012), 0.6, { rt: 0 });
      k.hip(0.34, 0.2, 0.34, { y: 0.6 });
    },
  },
  {
    id: "twin",
    name: "쌍둥이 박공",
    build(k) {
      k.gableHouse(0.32, 0.26, 0.5, 0.17, { x: -0.11, axis: "z" });
      k.gableHouse(0.32, 0.26, 0.4, 0.17, { x: 0.11, axis: "z" });
    },
  },
  {
    id: "barrel-tall",
    name: "반원 지붕 2층",
    build(k) {
      k.barrelHouse(0.4, 0.32, 0.44, { axis: "z" });
    },
  },
];

/* ───────────── 3단계: 대형 4종 ───────────── */

const TIER3 = [
  {
    id: "setback",
    name: "셋백 타워",
    build(k) {
      // 양옆으로 두 번 물러나는 한 덩어리 (앞·뒷면은 바닥부터 꼭대기까지 한 면)
      k.profile(
        [
          [-0.26, 0], [0.26, 0], [0.26, 0.42], [0.18, 0.42], [0.18, 0.86], [0.1, 0.86],
          [0.1, 1.28], [-0.1, 1.28], [-0.1, 0.86], [-0.18, 0.86], [-0.18, 0.42], [-0.26, 0.42],
        ],
        0.34
      );
    },
  },
  {
    id: "round",
    name: "원통 타워",
    build(k) {
      k.mass(circle(0.2), 1.25, { rt: R * 1.5, seg: 48 });
    },
  },
  {
    id: "pill",
    name: "알약 타워",
    build(k) {
      k.mass(rrect(0.5, 0.28, 0.14), 1.15, { rt: R * 1.5, seg: 16 });
    },
  },
  {
    id: "twin-tower",
    name: "두 동 타워",
    build(k) {
      // 아래층으로 이어진 높이가 다른 두 동: 바깥 면은 바닥부터 꼭대기까지 한 면
      k.profile(
        [
          [-0.27, 0], [0.27, 0], [0.27, 0.8], [0.07, 0.8], [0.07, 0.3], [-0.07, 0.3],
          [-0.07, 1.08], [-0.27, 1.08],
        ],
        0.32
      );
    },
  },
];

export const BUILDING_TIERS = { 1: TIER1, 2: TIER2, 3: TIER3 };

/**
 * 건물 하나 만들기.
 * @param {1|2|3} tier 단계
 * @param {number|string} [variant] 번호(0부터) 또는 id. 없으면 무작위.
 */
/**
 * 파스텔 시험 팔레트 (2026-12-03 친구 제안: 다채로운 색 시험). 단색 규칙과는 별개의 실험.
 * 너무 튀지 않게 채도는 낮추고 밝기는 높게 맞춘 8색.
 */
export const PASTELS = [
  0xf4a7b9, // 분홍
  0xf7c59f, // 살구
  0xf6e19c, // 레몬
  0xb5e2a8, // 연두
  0x9fd8cf, // 민트
  0xa9c8f2, // 하늘
  0xc3b3ec, // 라벤더
  0xe9b8de, // 연보라
];

export function makeBuilding(tier = 1, variant, color = BLUE) {
  const list = BUILDING_TIERS[tier] || TIER1;
  let def =
    typeof variant === "string"
      ? list.find((v) => v.id === variant)
      : typeof variant === "number"
        ? list[variant % list.length]
        : null;
  if (!def) def = list[Math.floor(Math.random() * list.length)];
  const kit = new Kit();
  def.build(kit);
  const group = kit.build(color);
  group.userData.kind = "house";
  group.userData.tier = tier;
  group.userData.houseVariant = def.id;
  group.userData.buildingColor = color;
  return orderBuilding(group);
}

/* ───────────── 진입로 ───────────── */

const DRIVE_W = 0.17; // 진입로 폭 (L)
const DRIVE_MAX = 1.0; // 이보다 멀면 진입로 없음 (L)

/**
 * 집과 가장 가까운 도로 사이를 도로색 띠(진입로)로 잇는다.
 * 집 그룹의 자식으로 붙으므로 집과 함께 생기고·사라지고·되돌려진다.
 * 집의 position·rotation이 정해진 뒤에 부른다. 다시 부르면 새로 맞춘다.
 */
export function fitDriveway(house, segments) {
  const old = house.getObjectByName("driveway");
  if (old) {
    house.remove(old);
    old.geometry.dispose();
    old.material.dispose();
  }
  if (!segments?.length) return null;
  const hx = house.position.x;
  const hz = house.position.z;
  let best = null;
  let bestD = Infinity;
  for (const s of segments) {
    const dx = s.end.x - s.start.x;
    const dz = s.end.z - s.start.z;
    const l2 = dx * dx + dz * dz || 1e-8;
    const t = Math.max(0, Math.min(1, ((hx - s.start.x) * dx + (hz - s.start.z) * dz) / l2));
    const px = s.start.x + dx * t;
    const pz = s.start.z + dz * t;
    const d = Math.hypot(px - hx, pz - hz);
    if (d < bestD) {
      bestD = d;
      best = { px, pz };
    }
  }
  if (!best || bestD - ROAD_WIDTH / 2 > DRIVE_MAX * CELL_L) return null;
  // 집 중심(집 밑에 가려짐)부터 도로 안쪽 조금까지 (도로가 위에서 덮는다).
  // 직각 금지: 도로와 만나는 곳은 둥글게 벌어지고(나팔꼴), 끝은 둥글다.
  const w = (DRIVE_W * CELL_L) / 2;
  const edge = bestD - ROAD_WIDTH / 2; // 도로 가장자리까지 거리
  if (edge < 0.01) return null; // 집이 길에 닿아 있으면 진입로가 필요 없다
  const f = Math.max(0, Math.min(w * 0.9, edge * 0.6, edge - w * 0.5)); // 벌어지는 반지름
  const end = bestD; // 도로 중심선까지 (도로 밑에 묻힘)
  const sh = new THREE.Shape();
  sh.moveTo(-w + w * 0.5, 0);
  sh.quadraticCurveTo(-w, 0, -w, w * 0.5);
  sh.lineTo(-w, edge - f);
  sh.quadraticCurveTo(-w, edge, -w - f, edge);
  sh.lineTo(-w - f, end);
  sh.lineTo(w + f, end);
  sh.lineTo(w + f, edge);
  sh.quadraticCurveTo(w, edge, w, edge - f);
  sh.lineTo(w, w * 0.5);
  sh.quadraticCurveTo(w, 0, w - w * 0.5, 0);
  sh.closePath();
  const geo = new THREE.ShapeGeometry(sh, 6);
  geo.rotateX(Math.PI / 2); // 평면 y → 월드 +z (도로 쪽)
  geo.translate(0, 0.028, 0);
  const mesh = new THREE.Mesh(geo, mapMat(tokens.road, { side: THREE.DoubleSide }));
  mesh.name = "driveway";
  // 월드 방향 → 집 기준 방향 (집이 돌아가 있어도 도로를 향하게)
  const yawWorld = Math.atan2(best.px - hx, best.pz - hz);
  mesh.rotation.y = yawWorld - house.rotation.y;
  orderRoad(mesh);
  house.add(mesh);
  return mesh;
}
