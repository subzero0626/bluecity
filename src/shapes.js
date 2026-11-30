import * as THREE from "three";
import { mapMat, propMat } from "./materials.js";
import { makePropShadow } from "./shadow.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  SIZE_CAR,
  SIZE_CAR_VS_ROAD,
  SIZE_TREE_CROWN,
  SIZE_TREE_HEIGHT,
  pickBuildingColor,
  shadow as shadowTok,
  tokens,
} from "./tokens.js";

const H = HOUSE_FOOTPRINT;

/** Solid-color house: box + roof prism. Point blues per mix. */
export function makeHouse() {
  const group = new THREE.Group();
  const w = H;
  const d = H * 0.78;
  // --size-house-height 0.35L
  const h = CELL_L * 0.35;
  const mat = propMat(pickBuildingColor());
  const radius = Math.hypot(w, d) * 0.55;

  if (shadowTok.underEdge) group.add(makePropShadow(radius));

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2;
  group.add(body);

  const roofH = H * 0.32;
  const roof = new THREE.Mesh(prismRoof(w * 1.02, roofH, d * 1.02), mat);
  roof.position.y = h + roofH / 2;
  group.add(roof);

  group.userData.kind = "house";
  group.userData.radius = radius;
  return group;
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
  const mat = propMat(tokens.tree);
  const crown = SIZE_TREE_CROWN;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - crown * 0.85);
  const trunkW = crown * 0.28;
  const radius = crown * 0.75;
  if (shadowTok.underEdge) group.add(makePropShadow(radius));
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(trunkW, trunkH, trunkW),
    mat
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const top = new THREE.Mesh(new THREE.BoxGeometry(crown, crown, crown), mat);
  top.position.y = trunkH + crown * 0.45;
  group.add(top);

  group.userData.kind = "tree";
  group.userData.treeKind = "box";
  group.userData.radius = radius;
  return group;
}

/** Variant B: stick + triangular prism crown (same palette). */
export function makeTreePrism() {
  const group = new THREE.Group();
  const mat = propMat(tokens.tree);
  const crown = SIZE_TREE_CROWN;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - crown * 0.9);
  const trunkW = crown * 0.26;
  const radius = crown * 0.8;
  if (shadowTok.underEdge) group.add(makePropShadow(radius));
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(trunkW, trunkH, trunkW),
    mat
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const prismH = crown * 1.05;
  const top = new THREE.Mesh(prismRoof(crown * 1.15, prismH, crown * 1.15), mat);
  top.position.y = trunkH + prismH / 2;
  group.add(top);

  group.userData.kind = "tree";
  group.userData.treeKind = "prism";
  group.userData.radius = radius;
  return group;
}

/** Flat park patch (1종) — no texture. */
export function makePark(size = H * 1.4) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size, 0.02, size * (0.7 + Math.random() * 0.4)),
    mapMat(tokens.park)
  );
  mesh.position.y = 0.01;
  mesh.userData.kind = "park";
  mesh.userData.size = size;
  mesh.userData.radius = size * 0.55;
  return mesh;
}

/** Flat water patch (1종) — no texture. */
export function makeWater(size = H * 1.6) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size * (0.8 + Math.random() * 0.4), 0.018, size * 0.7),
    mapMat(tokens.water)
  );
  mesh.position.y = 0.008;
  mesh.userData.kind = "water";
  mesh.userData.size = size;
  mesh.userData.radius = size * 0.55;
  return mesh;
}

/**
 * Mini Metro scale: tiny solid bar — --size-car 0.12L, ≤ 0.22 × road width.
 * --car-outline: off (solid fill only). Returns Group for soft shadow + yaw.
 */
export function makeCar(color = tokens.car) {
  const maxByRoad = ROAD_WIDTH * SIZE_CAR_VS_ROAD;
  const size = Math.min(SIZE_CAR, maxByRoad);
  const radius = size * 0.28;
  const cyl = Math.max(0.01, size - 2 * radius);
  const group = new THREE.Group();
  if (shadowTok.underEdge) group.add(makePropShadow(radius * 1.6));
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, cyl, 3, 6),
    mapMat(color)
  );
  mesh.rotation.z = Math.PI / 2;
  mesh.position.y = radius + 0.05;
  // No EdgesGeometry / outline — --car-outline: off
  group.add(mesh);
  group.userData.radius = radius;
  group.userData.worldSize = size;
  group.userData.kind = "car";
  return group;
}

export function houseClearRadius() {
  return H * 0.7;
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
