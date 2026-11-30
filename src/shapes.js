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
import { orderBuilding, orderCar, orderSurface } from "./z-order.js";

const H = HOUSE_FOOTPRINT;

/**
 * Solid-color house: box + roof prism.
 * Body and roof share one face color (base / point-a / point-b).
 * No palette-outside hues; cars stay on --color-car.
 */
export function makeHouse() {
  const group = new THREE.Group();
  const w = H;
  const d = H * 0.78;
  // --size-house-height 0.35L
  const h = CELL_L * 0.35;
  const face = pickBuildingColor();
  const mat = propMat(face);

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2;
  group.add(body);

  const roofH = H * 0.32;
  const roof = new THREE.Mesh(prismRoof(w * 1.02, roofH, d * 1.02), mat);
  roof.position.y = h + roofH / 2;
  group.add(roof);

  group.userData.kind = "house";
  group.userData.buildingColor = face;
  group.userData.radius = Math.hypot(w, d) * 0.55;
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
  const mat = propMat(tokens.tree);
  const crown = SIZE_TREE_CROWN;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - crown * 0.85);
  const trunkW = crown * 0.28;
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
  group.userData.radius = crown * 0.75;
  return orderBuilding(group);
}

/** Variant B: stick + triangular prism crown (same palette). */
export function makeTreePrism() {
  const group = new THREE.Group();
  const mat = propMat(tokens.tree);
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
  const top = new THREE.Mesh(prismRoof(crown * 1.15, prismH, crown * 1.15), mat);
  top.position.y = trunkH + prismH / 2;
  group.add(top);

  group.userData.kind = "tree";
  group.userData.treeKind = "prism";
  group.userData.radius = crown * 0.8;
  return orderBuilding(group);
}

/** Flat park patch (1종) — no texture. */
export function makePark(size = H * 1.4) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size, 0.02, size * (0.7 + Math.random() * 0.4)),
    mapMat(tokens.park)
  );
  mesh.position.y = 0.01;
  mesh.userData.kind = "park";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/** Flat water patch (1종) — no texture. */
export function makeWater(size = H * 1.6) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size * (0.8 + Math.random() * 0.4), 0.018, size * 0.7),
    mapMat(tokens.water)
  );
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
