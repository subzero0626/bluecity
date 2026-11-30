import * as THREE from "three";
import { mapMat, propMat } from "./materials.js";
import { CELL_L, tokens } from "./tokens.js";

/** House: low box + triangular prism roof. Scaled to cell. */
export function makeHouse() {
  const group = new THREE.Group();
  const w = CELL_L * 0.78;
  const d = CELL_L * 0.62;
  const h = CELL_L * 0.48;

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), propMat(tokens.building));
  body.position.y = h / 2;
  group.add(body);

  const roofH = CELL_L * 0.32;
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
  shadow.position.set(CELL_L * 0.06, 0.01, -CELL_L * 0.06);
  group.add(shadow);

  return group;
}

/** Tree: thin stick + small box crown. */
export function makeTree() {
  const group = new THREE.Group();
  const trunkH = CELL_L * 0.28;
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(CELL_L * 0.06, trunkH, CELL_L * 0.06),
    propMat(tokens.ink)
  );
  trunk.position.y = trunkH / 2;
  group.add(trunk);

  const crownS = CELL_L * 0.28;
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(crownS, crownS, crownS),
    propMat(tokens.building)
  );
  crown.position.y = trunkH + crownS * 0.45;
  group.add(crown);
  return group;
}

/** Tiny car: single solid box — still small vs road width. */
export function makeCar(color = tokens.car) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(CELL_L * 0.22, CELL_L * 0.1, CELL_L * 0.14),
    propMat(color)
  );
  mesh.position.y = CELL_L * 0.07;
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
