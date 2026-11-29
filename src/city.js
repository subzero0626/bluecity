import {
  distance,
  normalize,
  pointToSegmentDistance,
  sampleAlongLine,
  segmentIntersection,
} from "./geometry.js";
import { nextId, state } from "./state.js";

const ROAD_HALF_WIDTH = 6;
const BUILDING_CLEARANCE = 14;
const BUILDING_TYPES = [
  { key: "house", w: 12, h: 10, color: "#8fbc8f" },
  { key: "tower", w: 8, h: 16, color: "#4ea1d3" },
  { key: "shop", w: 14, h: 8, color: "#d39f4e" },
];

function pointNearAnyRoad(point) {
  return state.roads.some((road) => {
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

function maybePlaceBuilding(center, tangent, index) {
  const type = chooseBuildingType(index);
  const normal = { x: -tangent.y, y: tangent.x };
  const side = index % 2 === 0 ? 1 : -1;
  const offset = ROAD_HALF_WIDTH + type.h * 0.6 + 3;
  const candidate = {
    x: center.x + normal.x * offset * side,
    y: center.y + normal.y * offset * side,
  };

  if (pointNearAnyRoad(candidate) || hasBuildingCollision(candidate, type.w, type.h)) {
    return;
  }

  state.buildings.push({
    id: nextId("bld"),
    type: type.key,
    center: candidate,
    w: type.w,
    h: type.h,
    color: type.color,
    rotation: Math.atan2(tangent.y, tangent.x),
  });
}

function spawnBuildingsForRoad(road) {
  const points = sampleAlongLine(road.start, road.end, 26);
  const tangent = normalize({
    x: road.end.x - road.start.x,
    y: road.end.y - road.start.y,
  });

  points.forEach((p, idx) => {
    maybePlaceBuilding(p, tangent, idx);
  });
}

export function addRoad(start, end) {
  if (distance(start, end) < 12) {
    return false;
  }

  state.roads.push({
    id: nextId("road"),
    start: { ...start },
    end: { ...end },
  });

  recomputeIntersections();
  spawnBuildingsForRoad(state.roads[state.roads.length - 1]);
  return true;
}
