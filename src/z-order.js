/**
 * World layer z-order (design-tokens «레이어 z-order»).
 * Locked: bg0 · park/water1 · road2 · house/tree3 · car4 · select5 · preview6 · overlay7
 */
import { zWorld } from "./tokens.js";

/** Apply Three.js renderOrder (+ optional recurse into groups). */
export function applyRenderOrder(obj, order, { deep = true } = {}) {
  if (!obj) return obj;
  if (deep) {
    obj.traverse((o) => {
      o.renderOrder = order;
    });
  } else {
    obj.renderOrder = order;
  }
  return obj;
}

export function orderBg(obj) {
  return applyRenderOrder(obj, zWorld.bg);
}
export function orderSurface(obj) {
  return applyRenderOrder(obj, zWorld.surface);
}
export function orderRoad(obj) {
  return applyRenderOrder(obj, zWorld.road);
}
export function orderBuilding(obj) {
  return applyRenderOrder(obj, zWorld.building);
}
export function orderCar(obj) {
  return applyRenderOrder(obj, zWorld.car);
}
export function orderSelect(obj) {
  return applyRenderOrder(obj, zWorld.select);
}
export function orderPreview(obj) {
  return applyRenderOrder(obj, zWorld.preview);
}
