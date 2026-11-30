import * as THREE from "three";
import { mapMat, propMat } from "./materials.js";
import { HOUSE_FOOTPRINT, ROAD_WIDTH, tokens } from "./tokens.js";
import { mapMat } from "./materials.js";

const H = HOUSE_FOOTPRINT;

/** House: box + triangular roof. Footprint = HOUSE_FOOTPRINT (smaller than CELL_L). */
export function makeHouse() {
  const group = new THREE.Group();
  const w = H;
  const d = H * 0.78;
  const h = H * 0.55;

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), propMat(tokens.building));
  body.position.y = h / 2;
  group.add(body);

  const roofH = H * 0.36;
  const roof = new THREE.Mesh(
    prismRoof(w * 1.05, roofH, d * 1.05),
    propMat(tokens.accent)
  );
  roof.position.y = h + roofH / 2;
  group.add(roof);

  const shadow = new THREE.Mesh(
    new THREE.BoxGeometry(w * 1.05, 0.02, d * 1.15),
    mapMat(tokens.shadow)
  );
  shadow.position.set(H * 0.06, 0.01, -H * 0.06);
  group.add(shadow);

  return group;
}

/** Tree: thin stick + small box crown. */
export function makeTree() {
  const group = new THREE.Group();
  const trunkH = H * 0.32;
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(H * 0.07, trunkH, H * 0.07),
    propMat(tokens.ink)
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const crownS = H * 0.3;
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(crownS, crownS, crownS),
    propMat(tokens.building)
  );
  crown.position.y = trunkH + crownS * 0.45;
  group.add(crown);
  return group;
}

/**
 * Mini Metro–style car: one tiny solid bar only (no windows/wheels).
 * Sized vs road width, not house — reads as a color speck on the ribbon.
 */
export function makeCar(color = tokens.car) {
  const len = ROAD_WIDTH * 0.42;
  const wid = ROAD_WIDTH * 0.28;
  const ht = ROAD_WIDTH * 0.16;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(len, ht, wid),
    mapMat(color)
  );
  mesh.position.y = ht * 0.55 + 0.04;
  return mesh;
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
