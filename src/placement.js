import {
  normalize,
  pointToSegmentDistance,
  segmentIntersection,
  screenToWorld,
  worldToScreen,
} from "./geometry.js";
import { roadLineWidth } from "./road-drag.js";

function screenCamera(zoom) {
  return { zoom, offsetX: 0, offsetY: 0 };
}

export function buildingBox(center, w, h, zoom = 1) {
  const s = worldToScreen(center, screenCamera(zoom));
  const halfW = w * 0.55 * zoom;
  const halfD = h * 0.45 * zoom;
  const height = Math.max(w, h) * 0.9 * zoom;
  return {
    minX: s.x - halfW,
    maxX: s.x + halfW,
    minY: s.y - halfD - height,
    maxY: s.y + halfD,
  };
}

export function treeBox(center, zoom = 1) {
  const s = worldToScreen(center, screenCamera(zoom));
  const radius = 5.5 * zoom;
  return {
    minX: s.x - radius,
    maxX: s.x + radius,
    minY: s.y - 2 * zoom - radius,
    maxY: s.y + 5 * zoom,
  };
}

export function boxesOverlap(a, b, gap = 2) {
  return !(
    a.maxX + gap < b.minX ||
    b.maxX + gap < a.minX ||
    a.maxY + gap < b.minY ||
    b.maxY + gap < a.minY
  );
}

function pointInBox(point, box) {
  return point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY;
}

function segmentHitsBox(start, end, box, zoom) {
  const cam = screenCamera(zoom);
  const a = worldToScreen(start, cam);
  const b = worldToScreen(end, cam);
  if (pointInBox(a, box) || pointInBox(b, box)) {
    return true;
  }
  const edges = [
    [
      { x: box.minX, y: box.minY },
      { x: box.maxX, y: box.minY },
    ],
    [
      { x: box.maxX, y: box.minY },
      { x: box.maxX, y: box.maxY },
    ],
    [
      { x: box.maxX, y: box.maxY },
      { x: box.minX, y: box.maxY },
    ],
    [
      { x: box.minX, y: box.maxY },
      { x: box.minX, y: box.minY },
    ],
  ];
  return edges.some(([c, d]) => segmentIntersection(a, b, c, d));
}

export function roadTooClose(box, roads, zoom = 1) {
  const margin = roadLineWidth(zoom) / 2 + 8;
  const expanded = {
    minX: box.minX - margin,
    maxX: box.maxX + margin,
    minY: box.minY - margin,
    maxY: box.maxY + margin,
  };
  return roads.some((road) => segmentHitsBox(road.start, road.end, expanded, zoom));
}

export function pointBeside(anchor, tangent, side, pixels, zoom = 1) {
  const cam = screenCamera(zoom);
  const origin = worldToScreen(anchor, cam);
  const ahead = worldToScreen({ x: anchor.x + tangent.x, y: anchor.y + tangent.y }, cam);
  const sx = ahead.x - origin.x;
  const sy = ahead.y - origin.y;
  const len = Math.hypot(sx, sy) || 1;
  return screenToWorld(
    {
      x: origin.x + (-sy / len) * side * pixels,
      y: origin.y + (sx / len) * side * pixels,
    },
    cam
  );
}

export function findBuildingCenter(
  anchor,
  tangent,
  type,
  roads,
  buildings,
  preferredSide,
  zoom = 1.8,
  forbidden = []
) {
  const sides = [preferredSide, -preferredSide];
  for (const side of sides) {
    for (let pixels = 8; pixels <= 420; pixels += 3) {
      const center = pointBeside(anchor, tangent, side, pixels, zoom);
      const box = buildingBox(center, type.w, type.h, zoom);
      const tight = buildingBox(center, type.w, type.h, 1);
      if (roadTooClose(box, roads, zoom) || roadTooClose(tight, roads, 1)) {
        continue;
      }
      const overlaps = buildings.some((building) =>
        boxesOverlap(box, buildingBox(building.center, building.w, building.h, zoom), 6)
      );
      if (overlaps) {
        continue;
      }
      const hitsBridge = forbidden.some((ban) => {
        const candidate = buildingBox(center, type.w, type.h, ban.zoom);
        return ban.boxes.some((foot) => boxesOverlap(candidate, foot, 4));
      });
      if (hitsBridge) {
        continue;
      }
      return center;
    }
  }
  return null;
}

function closestRoad(point, roads) {
  let best = null;
  let bestDist = Infinity;
  for (const road of roads) {
    const dist = pointToSegmentDistance(point, road.start, road.end);
    if (dist < bestDist) {
      bestDist = dist;
      best = road;
    }
  }
  return best;
}

function screenDistanceToRoad(point, road, zoom) {
  const cam = screenCamera(zoom);
  return pointToSegmentDistance(
    worldToScreen(point, cam),
    worldToScreen(road.start, cam),
    worldToScreen(road.end, cam)
  );
}

function findTreeCenter(building, roads, buildings, trees, zoom) {
  const road = closestRoad(building.center, roads);
  if (!road) {
    return null;
  }
  const tangent = normalize({
    x: road.end.x - road.start.x,
    y: road.end.y - road.start.y,
  });
  let best = null;
  let bestDist = -1;
  for (const side of [1, -1]) {
    for (let pixels = 8; pixels <= 100; pixels += 3) {
      const center = pointBeside(building.center, tangent, side, pixels, zoom);
      const box = treeBox(center, Math.max(zoom, 1.8));
      const tight = treeBox(center, 1);
      if (
        roadTooClose(box, roads, Math.max(zoom, 1.8)) ||
        roadTooClose(tight, roads, 1)
      ) {
        continue;
      }
      const hitsBuilding = buildings.some((other) =>
        boxesOverlap(box, buildingBox(other.center, other.w, other.h, Math.max(zoom, 1.8)), 6)
      );
      if (hitsBuilding) {
        continue;
      }
      const hitsTree = trees.some((tree) =>
        boxesOverlap(box, treeBox(tree.center, Math.max(zoom, 1.8)), 6)
      );
      if (hitsTree) {
        continue;
      }
      const away = screenDistanceToRoad(center, road, zoom);
      if (away > bestDist) {
        bestDist = away;
        best = center;
      }
      break;
    }
  }
  return best;
}

export function layoutTrees(buildings, roads, zoom = 1) {
  const trees = [];
  for (const building of buildings) {
    if (building.type !== "house") {
      continue;
    }
    const center = findTreeCenter(building, roads, buildings, trees, zoom);
    if (!center) {
      continue;
    }
    trees.push({ buildingId: building.id, center });
  }
  return trees;
}
