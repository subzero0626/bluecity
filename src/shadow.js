import * as THREE from "three";
import { mapMat } from "./materials.js";
import { CELL_L, ROAD_WIDTH, shadow as shadowTok } from "./tokens.js";

/**
 * Soft ground shadow (design-tokens «그림자»).
 * --shadow-dir 225deg screen lower-left · --shadow-len 0.08L · layers 1 · under-edge.
 * World XZ mapped for ortho camera offset (14,17,14).
 */

let _mat = null;

/** Inset vs road-edge pad so edge keeps the outer silhouette. */
export const ROAD_SHADOW_W = ROAD_WIDTH * 0.92;

export function shadowMaterial() {
  if (_mat) return _mat;
  _mat = mapMat(shadowTok.color, {
    transparent: true,
    opacity: shadowTok.opacity,
    depthWrite: false,
  });
  return _mat;
}

/** World-space XZ offset for one soft shadow layer. */
export function shadowWorldOffset(len = shadowTok.len * CELL_L) {
  const rad = (shadowTok.dirDeg * Math.PI) / 180;
  // CSS-like: 0° = screen up, clockwise. 225° → lower-left.
  const sx = Math.sin(rad);
  const sy = Math.cos(rad);
  const inv = Math.SQRT1_2;
  // Camera from (+X,+Z): screen right ≈ (+X,−Z), screen up ≈ (−X,−Z).
  return {
    x: (inv * sx - inv * sy) * len,
    z: (-inv * sx - inv * sy) * len,
  };
}

/** Local XZ so a child keeps a fixed world shadow direction under parent yaw. */
export function shadowLocalOffset(parentYaw, len) {
  const w = shadowWorldOffset(len);
  const c = Math.cos(-parentYaw);
  const s = Math.sin(-parentYaw);
  return {
    x: w.x * c - w.z * s,
    z: w.x * s + w.z * c,
  };
}

/**
 * Flat soft blob under props/cars. Parent may be yawed — call
 * alignShadow(mesh, yaw) after setting rotation (and when yaw changes).
 */
export function makePropShadow(radius) {
  const r = Math.max(0.08, radius * 1.15);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(r * 2, 0.01, r * 2),
    shadowMaterial()
  );
  mesh.position.y = 0.003;
  mesh.renderOrder = -2;
  mesh.userData.isShadow = true;
  alignShadow(mesh, 0);
  return mesh;
}

/** Road ribbon shadow — fill footprint only (edge stays outermost). */
export function makeRoadShadow(length) {
  const len = Math.max(0.05, length);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.01, ROAD_SHADOW_W),
    shadowMaterial()
  );
  mesh.renderOrder = -2;
  mesh.userData.isShadow = true;
  return mesh;
}

export function alignShadow(mesh, parentYaw) {
  if (!mesh?.userData?.isShadow) return;
  const o = shadowLocalOffset(parentYaw);
  mesh.position.x = o.x;
  mesh.position.z = o.z;
}

/** Find shadow child and realign after parent yaw changes. */
export function alignGroupShadow(group, parentYaw) {
  if (!group) return;
  for (const c of group.children) {
    if (c.userData?.isShadow) alignShadow(c, parentYaw);
  }
}
