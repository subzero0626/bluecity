import {
  distance,
  normalize,
  pointToSegmentDistance,
  sampleAlongLine,
  segmentIntersection,
} from "./geometry.js";
import { nextId, recordRoadStroke, state } from "./state.js";

const ROAD_HALF_WIDTH = 6;
const BUILDING_CLEARANCE = 12;
// Colors/textures align with UI#1 tokens / flat swatches (house/office/market).
const BUILDING_TYPES = [
  { key: "house", w: 12, h: 10, color: "#ef8a5a", texture: "flat-house" },
  { key: "tower", w: 8, h: 16, color: "#7f8cff", texture: "flat-office" },
  { key: "shop", w: 14, h: 8, color: "#ffd166", texture: "flat-market" },
];

export const ROAD_RULES = {
  minLength: 12,
  snapDeg: 15,
};

function pointNearAnyRoad(point, ignoreRoadId = null) {
  return state.roads.some((road) => {
    if (ignoreRoadId && road.id === ignoreRoadId) {
      return false;
    }
    return pointToSegmentDistance(point, road.start, road.end) < BUILDING_CLEARANCE;
  });
}

function hasBuildingCollision(center, w, h) {
  for (const b of state.buildings) {
    const minDist = (Math.max(w, b.w) + Math.max(h, b.h)) * 0.45;
    if (distance(center, b.center) < minDist) {
      return true;
    }
  }
  return false;
}

function chooseBuildingType(index) {
  return BUILDING_TYPES[index % BUILDING_TYPES.length];
}

function addIntersection(point, sourceRoadIds) {
  const existing = state.intersections.find((i) => distance(i.point, point) < 2.5);
  if (existing) {
    for (const id of sourceRoadIds) {
      if (!existing.roadIds.includes(id)) {
        existing.roadIds.push(id);
      }
    }
    return existing.id;
  }

  const intersection = {
    id: nextId("ix"),
    point,
    roadIds: [...sourceRoadIds],
  };
  state.intersections.push(intersection);
  return intersection.id;
}

function splitRoadAtPoint(road, point) {
  const aLen = distance(road.start, point);
  const bLen = distance(point, road.end);
  if (aLen < 4 || bLen < 4) {
    return;
  }

  const left = {
    ...road,
    id: nextId("road"),
    end: { ...point },
  };
  const right = {
    ...road,
    id: nextId("road"),
    start: { ...point },
  };

  const idx = state.roads.findIndex((r) => r.id === road.id);
  if (idx >= 0) {
    state.roads.splice(idx, 1, left, right);
  }
}

function recomputeIntersections() {
  state.intersections.length = 0;
  const roadsSnapshot = [...state.roads];
  for (let i = 0; i < roadsSnapshot.length; i += 1) {
    for (let j = i + 1; j < roadsSnapshot.length; j += 1) {
      const a = roadsSnapshot[i];
      const b = roadsSnapshot[j];
      const p = segmentIntersection(a.start, a.end, b.start, b.end);
      if (!p) {
        continue;
      }
      addIntersection(p, [a.id, b.id]);
      splitRoadAtPoint(a, p);
      splitRoadAtPoint(b, p);
    }
  }
}

function maybePlaceBuilding(center, tangent, index, roadId) {
  const type = chooseBuildingType(index);
  const normal = { x: -tangent.y, y: tangent.x };
  const side = index % 2 === 0 ? 1 : -1;
  const offset = ROAD_HALF_WIDTH + type.h * 0.6 + 4;
  const candidate = {
    x: center.x + normal.x * offset * side,
    y: center.y + normal.y * offset * side,
  };

  // Keep buildings off other roads; current road clearance is handled by offset.
  if (pointNearAnyRoad(candidate, roadId) || hasBuildingCollision(candidate, type.w, type.h)) {
    return false;
  }

  state.buildings.push({
    id: nextId("bld"),
    type: type.key,
    center: candidate,
    w: type.w,
    h: type.h,
    color: type.color,
    texture: type.texture,
    rotation: Math.atan2(tangent.y, tangent.x),
    spawnedAt: Date.now(),
  });
  return true;
}

function spawnBuildingsForRoad(road) {
  let points = sampleAlongLine(road.start, road.end, 20);
  if (points.length === 0) {
    points = [
      {
        x: (road.start.x + road.end.x) * 0.5,
        y: (road.start.y + road.end.y) * 0.5,
      },
    ];
  }

  const tangent = normalize({
    x: road.end.x - road.start.x,
    y: road.end.y - road.start.y,
  });

  let added = 0;
  points.forEach((p, idx) => {
    if (maybePlaceBuilding(p, tangent, idx, road.id)) {
      added += 1;
    }
  });
  return added;
}

export function addRoad(start, end) {
  if (distance(start, end) < ROAD_RULES.minLength) {
    return { ok: false, buildingsAdded: 0 };
  }

  const road = {
    id: nextId("road"),
    start: { ...start },
    end: { ...end },
  };
  state.roads.push(road);
  recordRoadStroke();

  // Spawn against original geometry before intersection splits rewrite the road list.
  const buildingsAdded = spawnBuildingsForRoad(road);
  recomputeIntersections();

  return { ok: true, buildingsAdded, strokes: state.roadStrokes, segments: state.roads.length };
}
