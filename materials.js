import * as THREE from "three";

/** Unlit — keeps token whites/ribbons from going mid-gray under lights. */
export function mapMat(color, opts = {}) {
  return new THREE.MeshBasicMaterial({
    color,
    ...opts,
  });
}

/** Lit flat shading for simple 3D props (houses, trees, cars). */
export function propMat(color) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true });
}
