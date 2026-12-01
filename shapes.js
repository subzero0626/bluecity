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

const H = HOUSE_FOOTPRINT;

/** R1 plan 4-1: read new tokens via namespace + code defaults (designer may lag). */
const HOUSE_VARIANTS = {
  gable: { w: 0.45, d: 0.35, h: 0.35, roofH: 0.15 },
  flat: { w: 0.6, d: 0.42, h: 0.28, roofH: 0.04 },
  ...(T.houseVariants || {}),
};
const ROOF = T.tokens.roof ?? null;
const ROOF_FLAT = T.tokens.roofFlat ?? ROOF;
const TRUNK = T.tokens.trunk ?? T.tokens.tree;
const TREE_ALT = T.tokens.treeAlt ?? T.tokens.tree;

/**
 * House, 2 silhouettes (R1 B4).
 *  - "gable": single-storey box + ridge prism roof
 *  - "flat":  wide low box + thin overhanging eave slab
 * No arg → 50/50. Body = pickBuildingColor(), roof = tokens.roof (fallback body).
 * userData.halfW/halfD = local footprint half extents (x along road, z across).
 */
export function makeHouse(variant) {
  const kind =
    variant === "gable" || variant === "flat"
      ? variant
      : Math.random() < 0.5
        ? "gable"
        : "flat";
  const v = HOUSE_VARIANTS[kind];
  const group = new THREE.Group();
  const w = v.w * CELL_L;
  const d = v.d * CELL_L;
  const h = v.h * CELL_L;
  const roofH = v.roofH * CELL_L;
  const face = pickBuildingColor();
  const mat = propMat(face);
  const roofMat = propMat(ROOF ?? face);

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2;
  group.add(body);

  let halfW = w / 2;
  let halfD = d / 2;
  if (kind === "gable") {
    const rw = w * 1.04;
    const rd = d * 1.08;
    const roof = new THREE.Mesh(prismRoof(rw, roofH, rd), roofMat);
    roof.position.y = h + roofH / 2;
    group.add(roof);
    halfW = rw / 2;
    halfD = rd / 2;
  } else {
    const ew = w * 1.06;
    const ed = d * 1.08;
    const eave = new THREE.Mesh(new THREE.BoxGeometry(ew, roofH, ed), propMat(ROOF_FLAT ?? face));
    eave.position.y = h + roofH / 2;
    group.add(eave);
    halfW = ew / 2;
    halfD = ed / 2;
  }

  group.userData.kind = "house";
  group.userData.houseVariant = kind;
  group.userData.buildingColor = face;
  group.userData.halfW = halfW;
  group.userData.halfD = halfD;
  group.userData.radius = Math.hypot(halfW, halfD);
  return orderBuilding(group);
}

/**
 * Two simple tree solids (design-tokens): stick + crown.
 * kind "box" | "prism" — default random. Density/placement stays Dev A.
 */
export function makeTree(kind) {
  const type = kind === "box" || kind === "prism" ? kind : Math.random() < 0.5 ? "box" : "prism";
  return type === "prism" ? makeTreePrism() : makeTreeBox();
}

/** Variant A: stick + box crown (--size-tree-height / crown). */
export function makeTreeBox() {
  const group = new THREE.Group();
  const mat = propMat(TRUNK);
  const crownMat = propMat(pickTreeColor());
  const crown = SIZE_TREE_CROWN;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - crown * 0.85);
  const trunkW = crown * 0.28;
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(trunkW, trunkH, trunkW),
    mat
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const top = new THREE.Mesh(new THREE.BoxGeometry(crown, crown, crown), crownMat);
  top.position.y = trunkH + crown * 0.45;
  group.add(top);

  group.userData.kind = "tree";
  group.userData.treeKind = "box";
  group.userData.halfW = crown / 2;
  group.userData.halfD = crown / 2;
  group.userData.radius = crown * 0.75;
  return orderBuilding(group);
}

/** Variant B: stick + triangular prism crown (same palette). */
export function makeTreePrism() {
  const group = new THREE.Group();
  const mat = propMat(TRUNK);
  const crownMat = propMat(pickTreeColor());
  const crown = SIZE_TREE_CROWN;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - crown * 0.9);
  const trunkW = crown * 0.26;
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(trunkW, trunkH, trunkW),
    mat
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const prismH = crown * 1.05;
  const top = new THREE.Mesh(prismRoof(crown * 1.15, prismH, crown * 1.15), crownMat);
  top.position.y = trunkH + prismH / 2;
  group.add(top);

  group.userData.kind = "tree";
  group.userData.treeKind = "prism";
  group.userData.halfW = crown * 0.575;
  group.userData.halfD = crown * 0.575;
  group.userData.radius = crown * 0.8;
  return orderBuilding(group);
}

/** Flat park patch (1종) — no texture. */
export function makePark(size = H * 1.4) {
  const depth = size * (0.7 + Math.random() * 0.4);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size, 0.02, depth),
    mapMat(tokens.park)
  );
  mesh.userData.halfW = size / 2;
  mesh.userData.halfD = depth / 2;
  mesh.position.y = 0.01;
  mesh.userData.kind = "park";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/** Flat water patch (1종) — no texture. */
export function makeWater(size = H * 1.6) {
  const width = size * (0.8 + Math.random() * 0.4);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.018, size * 0.7),
    mapMat(tokens.water)
  );
  mesh.userData.halfW = width / 2;
  mesh.userData.halfD = (size * 0.7) / 2;
  mesh.position.y = 0.008;
  mesh.userData.kind = "water";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/**
 * Mini Metro scale: tiny solid bar — --size-car 0.12L, ≤ 0.22 × road width.
 */
export function makeCar(color = tokens.car) {
  const maxByRoad = ROAD_WIDTH * SIZE_CAR_VS_ROAD;
  const size = Math.min(SIZE_CAR, maxByRoad);
  const radius = size * 0.28;
  const cyl = Math.max(0.01, size - 2 * radius);
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, cyl, 3, 6),
    mapMat(color)
  );
  mesh.rotation.z = Math.PI / 2;
  mesh.position.y = radius + 0.05;
  mesh.userData.radius = radius;
  return orderCar(mesh);
}

export function houseClearRadius() {
  return H * 0.7;
}

/** Crown color: tokens.tree / tokens.treeAlt (fallback tree). */
function pickTreeColor() {
  return Math.random() < 0.5 ? T.tokens.tree : TREE_ALT;
}

function prismRoof(width, height, depth) {
  const hw = width / 2;
  const hd = depth / 2;
  const hh = height / 2;
  const vertices = new Float32Array([
    -hw, -hh, -hd,
    hw, -hh, -hd,
    0, hh, -hd,
    -hw, -hh, hd,
    hw, -hh, hd,
    0, hh, hd,
  ]);
  const indices = [
    0, 2, 1,
    3, 4, 5,
    0, 1, 4, 0, 4, 3,
    0, 3, 5, 0, 5, 2,
    1, 2, 5, 1, 5, 4,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
