import * as THREE from "three";
import { mapMat, propMat } from "./materials.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  SIZE_CAR,
  SIZE_CAR_VS_ROAD,
  SIZE_TREE_CROWN,
  SIZE_TREE_HEIGHT,
  pickBuildingColor,
  tokens,
} from "./tokens.js";
import * as T from "./tokens.js";
import { orderBuilding, orderCar, orderSurface } from "./z-order.js";
import { makeBuilding, roundPoly } from "./buildings.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { castsShadow } from "./shadows.js";

const H = HOUSE_FOOTPRINT;

const TRUNK = T.tokens.trunk ?? T.tokens.tree;
const TREE_ALT = T.tokens.treeAlt ?? T.tokens.tree;

/**
 * House = 1단계 소형 주택 10종 중 하나 (buildings.js).
 * variant: 번호 또는 id, 없으면 무작위. tier: 1~3 (업그레이드용).
 * userData.halfW/halfD = local footprint half extents (x along road, z across).
 */
export function makeHouse(variant, tier = 1) {
  return makeBuilding(tier, variant);
}

/**
 * 나무 3종 (2026-12-04, 단순한 로우폴리 — 파키텍트풍 참고):
 *  - "round"   활엽수: 곧은 줄기 + 큰 잎 덩어리 1개와 작은 덩어리 1~2개
 *  - "conifer" 침엽수: 원뿔 2~3층
 *  - "poplar"  미루나무: 길쭉한 잎 덩어리 하나
 * 면은 각지게(flat shading), 꼭짓점은 살짝 흔들어 손으로 깎은 느낌.
 * 같은 색 조각은 하나로 합쳐 나무 1그루 = 메시 2~3개.
 * 옛 이름 "box"→round, "prism"→conifer 호환. 없으면 무작위.
 */
export function makeTree(kind) {
  const alias = { box: "round", prism: "conifer" };
  let type = alias[kind] || kind;
  if (type !== "round" && type !== "conifer" && type !== "poplar") {
    const r = Math.random();
    type = r < 0.5 ? "round" : r < 0.82 ? "conifer" : "poplar";
  }
  if (type === "conifer") return makeTreeConifer();
  if (type === "poplar") return makeTreePoplar();
  return makeTreeRound();
}

/** 옛 이름 호환 */
export const makeTreeBox = () => makeTreeRound();
export const makeTreePrism = () => makeTreeConifer();

/** 매끈한 음영 재질 (자동차 등). */
function smoothMat(color) {
  const m = propMat(color);
  m.flatShading = false;
  return m;
}

const rand = (a, b) => a + Math.random() * (b - a);

/** 같은 자리 꼭짓점은 같이 움직이도록(틈 안 생김) 무작위로 흔든다. */
function jitter(geo, amt) {
  const pos = geo.attributes.position;
  const moved = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key =
      Math.round(pos.getX(i) * 1e4) + "," + Math.round(pos.getY(i) * 1e4) + "," + Math.round(pos.getZ(i) * 1e4);
    let d = moved.get(key);
    if (!d) {
      d = [rand(-amt, amt), rand(-amt, amt), rand(-amt, amt)];
      moved.set(key, d);
    }
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  pos.needsUpdate = true;
  return geo;
}

/** 덩어리들을 한 메시로 합친다 (position 만 사용, 법선은 다시 계산). */
function mergeParts(parts) {
  let total = 0;
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    total += n.attributes.position.count;
    return n;
  });
  const arr = new Float32Array(total * 3);
  let o = 0;
  for (const g of flat) {
    arr.set(g.attributes.position.array, o);
    o += g.attributes.position.array.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  out.computeVertexNormals();
  return out;
}

/** 잎 덩어리 하나: 찌그러진 20면체 */
function leafClump(r, x, y, z, sy = 1) {
  const g = new THREE.IcosahedronGeometry(r, 0);
  jitter(g, r * 0.05);
  g.scale(rand(0.92, 1.08), sy * rand(0.85, 1.0), rand(0.92, 1.08));
  g.rotateY(rand(0, Math.PI * 2));
  g.translate(x, y, z);
  return g;
}

/** 위로 갈수록 가늘어지는 줄기/가지 (밑동 b → 끝 t). */
function limb(b, t, rb, rt) {
  const dir = new THREE.Vector3(t.x - b.x, t.y - b.y, t.z - b.z);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(rt, rb, len, 6, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(b.x, b.y, b.z);
  return g;
}

function shade(hex, dl) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, dl);
  return c;
}

function finishTree(group, inner, type, r) {
  const k = rand(0.85, 1.15);
  inner.scale.setScalar(k);
  inner.rotation.y = rand(0, Math.PI * 2);
  group.add(inner);
  castsShadow(group);
  group.userData.kind = "tree";
  group.userData.treeKind = type;
  group.userData.halfW = r * k;
  group.userData.halfD = r * k;
  group.userData.radius = r * k * 1.2;
  return orderBuilding(group);
}

/** 활엽수: 곧은 줄기 + 큰 잎 덩어리 1개와 작은 덩어리 1~2개. */
export function makeTreeRound() {
  const C = SIZE_TREE_CROWN;
  const Ht = SIZE_TREE_HEIGHT;
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const base = pickTreeColor();

  const top = Ht * 0.45;
  const wood = [limb({ x: 0, y: -0.05, z: 0 }, { x: 0, y: top + C * 0.3, z: 0 }, C * 0.09, C * 0.06)];
  const main = [leafClump(C * 0.6, 0, top + C * 0.5, 0)];
  const side = [];
  const n = Math.random() < 0.5 ? 1 : 2;
  const a0 = rand(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = a0 + i * Math.PI * rand(0.8, 1.2);
    side.push(leafClump(C * rand(0.36, 0.42), Math.cos(a) * C * 0.42, top + C * rand(0.3, 0.75), Math.sin(a) * C * 0.42));
  }

  inner.add(new THREE.Mesh(mergeParts(wood), propMat(TRUNK)));
  inner.add(new THREE.Mesh(mergeParts(main), propMat(shade(base, 0.02))));
  inner.add(new THREE.Mesh(mergeParts(side), propMat(shade(base, -0.05))));
  return finishTree(group, inner, "round", C * 0.75);
}

/** 침엽수: 원뿔 2~3층을 겹쳐 쌓는다. */
export function makeTreeConifer() {
  const C = SIZE_TREE_CROWN;
  const Ht = SIZE_TREE_HEIGHT;
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const base = pickTreeColor();

  const trunkTop = Ht * 0.3;
  const wood = [limb({ x: 0, y: -0.05, z: 0 }, { x: 0, y: trunkTop + C * 0.3, z: 0 }, C * 0.08, C * 0.05)];
  const dark = [];
  const light = [];
  const tiers = Math.random() < 0.5 ? 2 : 3;
  const R0 = C * rand(0.6, 0.68);
  let y = trunkTop - C * 0.05;
  for (let i = 0; i < tiers; i++) {
    const t = tiers > 1 ? i / (tiers - 1) : 0;
    const r = R0 * (1 - t * 0.5);
    const h = C * (0.95 - t * 0.2);
    const g = new THREE.ConeGeometry(r, h, 6, 1);
    g.rotateY(rand(0, Math.PI * 2));
    g.translate(0, y + h / 2, 0);
    (i % 2 ? light : dark).push(g);
    y += h * 0.55;
  }
  inner.add(new THREE.Mesh(mergeParts(wood), propMat(TRUNK)));
  inner.add(new THREE.Mesh(mergeParts(dark), propMat(shade(base, -0.04))));
  inner.add(new THREE.Mesh(mergeParts(light), propMat(shade(base, 0.03))));
  return finishTree(group, inner, "conifer", R0);
}

/** 미루나무: 길쭉한 잎 덩어리 하나. */
export function makeTreePoplar() {
  const C = SIZE_TREE_CROWN;
  const Ht = SIZE_TREE_HEIGHT;
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const base = pickTreeColor();

  const trunkTop = Ht * 0.3;
  const wood = [limb({ x: 0, y: -0.05, z: 0 }, { x: 0, y: trunkTop + C * 0.4, z: 0 }, C * 0.08, C * 0.05)];
  const r = C * 0.4;
  const leaf = [leafClump(r, 0, trunkTop + r * 1.9, 0, 2.3)];
  inner.add(new THREE.Mesh(mergeParts(wood), propMat(TRUNK)));
  inner.add(new THREE.Mesh(mergeParts(leaf), propMat(shade(base, 0.0))));
  return finishTree(group, inner, "poplar", r);
}

/** 바닥에 까는 둥근 사각 면 (직각 없음). */
function roundPatch(w, d, color) {
  const r = Math.min(w, d) * 0.32;
  const a = w / 2;
  const b = d / 2;
  const s = new THREE.Shape();
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b);
  s.quadraticCurveTo(a, -b, a, -b + r);
  s.lineTo(a, b - r);
  s.quadraticCurveTo(a, b, a - r, b);
  s.lineTo(-a + r, b);
  s.quadraticCurveTo(-a, b, -a, b - r);
  s.lineTo(-a, -b + r);
  s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ShapeGeometry(s, 8);
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, mapMat(color));
}

/** Flat park patch (1종) — 둥근 사각. */
export function makePark(size = H * 1.4) {
  const depth = size * (0.7 + Math.random() * 0.4);
  const mesh = roundPatch(size, depth, tokens.park);
  mesh.userData.halfW = size / 2;
  mesh.userData.halfD = depth / 2;
  mesh.position.y = 0.02;
  mesh.userData.kind = "park";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/** Flat water patch (1종) — 둥근 사각. */
export function makeWater(size = H * 1.6) {
  const width = size * (0.8 + Math.random() * 0.4);
  const mesh = roundPatch(width, size * 0.7, tokens.water);
  mesh.userData.halfW = width / 2;
  mesh.userData.halfD = (size * 0.7) / 2;
  mesh.position.y = 0.017;
  mesh.userData.kind = "water";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/**
 * Mini Metro scale: tiny solid bar — --size-car 0.12L, ≤ SIZE_CAR_VS_ROAD × road width.
 */
export function makeCar(color = tokens.car) {
  const maxByRoad = ROAD_WIDTH * SIZE_CAR_VS_ROAD;
  const size = Math.min(SIZE_CAR, maxByRoad);
  // 바깥 그룹의 scale은 cars.js가 등장 연출(0.7→1)에 쓰므로, 크기는 안쪽 그룹에.
  const model = new THREE.Group();
  model.add(carBody(color)); // 바퀴 없음 (2026-12-03 사용자)
  model.scale.setScalar(size); // 치수는 차 길이 1 기준
  const car = new THREE.Group();
  car.add(model);
  car.position.y = 0.058; // 그림자 받이(0.055) 위에 올려야 차 그림자가 도로에 진다
  car.userData.radius = size * 0.28;
  castsShadow(car, false); // 건물과 같은 그림자 맵 방식 (2026-12-03 사용자: 건물처럼)
  return orderCar(car);
}

/**
 * 3D 자동차 (2026-12-03 사용자: 사각 박스 말고 3D로).
 * 바퀴 없이 차체만. 옆모습(앞 = +x)을 둥근 단면 하나로 그려 폭 방향으로 뽑는다 → 차체와 지붕 사이 이음선 없음.
 * 직각 없음: 모든 꼭짓점을 둥글리고, 모서리는 bevel로 한 번 더 굴린다. 창문·라이트 없음(단색).
 */
const CAR_W = 0.5; // 폭 (길이 1 기준)
const CAR_BEVEL = 0.035;
let _carBodyGeo = null;
function carBodyGeometry() {
  if (_carBodyGeo) return _carBodyGeo;
  // 짧은 변이 있으면 bevel 안쪽 오프셋이 뒤집혀 가시가 생긴다 → 꼭짓점을 적게, 변은 길게.
  const side = roundPoly(
    [
      [-0.5, 0], // 뒤 아래
      [0.5, 0], // 앞 아래
      [0.5, 0.2], // 앞 범퍼 위
      [0.2, 0.25], // 보닛 끝
      [0.02, 0.43], // 앞유리 위 (비스듬히 → 날렵하게)
      [-0.3, 0.43], // 지붕 뒤
      [-0.5, 0.24], // 뒤
    ],
    [0.08, 0.08, 0.08, 0.06, 0.09, 0.12, 0.08]
  );
  let g = new THREE.ExtrudeGeometry(side, {
    depth: CAR_W,
    bevelEnabled: true,
    bevelThickness: CAR_BEVEL,
    bevelSize: CAR_BEVEL,
    bevelOffset: -CAR_BEVEL, // 바깥 치수 = 단면 그대로
    bevelSegments: 3,
    curveSegments: 6,
  });
  g.translate(0, 0, -CAR_W / 2);
  g.deleteAttribute("uv");
  g = toCreasedNormals(g.toNonIndexed(), Math.PI / 5);
  _carBodyGeo = g;
  return g;
}

function carBody(color) {
  const m = new THREE.Mesh(carBodyGeometry(), smoothMat(color));
  m.name = "car-body";
  return m;
}

export function houseClearRadius() {
  return H * 0.7;
}

/** Crown color: tokens.tree / tokens.treeAlt (fallback tree). */
function pickTreeColor() {
  return Math.random() < 0.5 ? T.tokens.tree : TREE_ALT;
}
