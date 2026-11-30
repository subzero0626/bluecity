import { distance, normalize } from "./geometry.js";

export const MARKINGS = {
  dash: 6,
  gap: 4,
  freeInset: 3,
  junctionInset: 12,
  crossOffset: 5,
  stripeCount: 4,
  stripeGap: 1.6,
  lane: "#f7f4ee",
  zebra: "#f7f4ee",
};

export function insetFor(point, intersections, epsilon = 2.5) {
  const atJunction = intersections.some((item) => distance(item.point, point) <= epsilon);
  return atJunction ? MARKINGS.junctionInset : MARKINGS.freeInset;
}

export function centerDashes(start, end, ends = {}) {
  const len = distance(start, end);
  const dir = normalize({ x: end.x - start.x, y: end.y - start.y });
  if (dir.x === 0 && dir.y === 0) {
    return [];
  }
  const startInset = ends.startInset ?? MARKINGS.freeInset;
  const endInset = ends.endInset ?? MARKINGS.freeInset;
  const dashes = [];
  let traveled = startInset;
  while (traveled + MARKINGS.dash <= len - endInset + 1e-6) {
    dashes.push({
      start: {
        x: start.x + dir.x * traveled,
        y: start.y + dir.y * traveled,
      },
      end: {
        x: start.x + dir.x * (traveled + MARKINGS.dash),
        y: start.y + dir.y * (traveled + MARKINGS.dash),
      },
    });
    traveled += MARKINGS.dash + MARKINGS.gap;
  }
  return dashes;
}

export function armsAt(point, roads, epsilon = 2.5) {
  const arms = [];
  for (const road of roads) {
    const startNear = distance(road.start, point) <= epsilon;
    const endNear = distance(road.end, point) <= epsilon;
    if (startNear && !endNear) {
      arms.push({ roadId: road.id, tip: { x: road.end.x, y: road.end.y } });
    } else if (endNear && !startNear) {
      arms.push({ roadId: road.id, tip: { x: road.start.x, y: road.start.y } });
    }
  }
  return arms;
}

export function crosswalkCenters(point, tip) {
  const len = distance(point, tip);
  const needed = MARKINGS.crossOffset + (MARKINGS.stripeCount - 1) * MARKINGS.stripeGap;
  if (len < needed + 2) {
    return [];
  }
  const dir = normalize({ x: tip.x - point.x, y: tip.y - point.y });
  const centers = [];
  for (let i = 0; i < MARKINGS.stripeCount; i += 1) {
    const traveled = MARKINGS.crossOffset + i * MARKINGS.stripeGap;
    centers.push({
      x: point.x + dir.x * traveled,
      y: point.y + dir.y * traveled,
    });
  }
  return centers;
}

export function crosswalksFor(intersections, roads) {
  const packs = [];
  for (const intersection of intersections) {
    for (const arm of armsAt(intersection.point, roads)) {
      const centers = crosswalkCenters(intersection.point, arm.tip);
      if (centers.length === 0) {
        continue;
      }
      packs.push({
        point: intersection.point,
        tip: arm.tip,
        roadId: arm.roadId,
        centers,
      });
    }
  }
  return packs;
}
