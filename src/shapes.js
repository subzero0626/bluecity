import * as THREE from "three";
import { CELL_L, tokens } from "./tokens.js";

const mat = (color) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true });

/** House: low box + triangular prism roof. No windows/texture. */
export function makeHouse() {
  const group = new THREE.Group();
  const w = CELL_L * 0.72;
  const d = CELL_L * 0.58;
  const h = 0.55;

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(tokens.building));
  body.position.y = h / 2;
  group.add(body);

  const roofH = 0.38;
  const roof = new THREE.Mesh(
    prismRoof(w * 1.05, roofH, d * 1.05),
    mat(tokens.accent)
  );
  roof.position.y = h + roofH / 2;
  group.add(roof);

  const shadow = new THREE.Mesh(
    new THREE.BoxGeometry(w * 1.05, 0.02, d * 1.15),
    mat(tokens.shadow)
  );
  shadow.position.set(0.08, 0.01, -0.08);
  group.add(shadow);

  return group;
}

/** Tree: thin stick + small box crown. */
export function makeTree() {
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.35, 0.08),
    mat(tokens.ink)
  );
  trunk.position.y = 0.175;
  group.add(trunk);

  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.32, 0.32),
    mat(tokens.building)
  );
  crown.position.y = 0.48;
  group.add(crown);
  return group;
}

/** Tiny car: single solid box. */
export function makeCar(color = tokens.car) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.12, 0.14),
    mat(color)
  );
  mesh.position.y = 0.08;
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
