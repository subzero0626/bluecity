import {
  distance,
  normalize,
  pointToSegmentDistance,
  sampleAlongLine,
  segmentIntersection,
} from "./geometry.js";
import { boxesOverlap, buildingBox, findBuildingCenter, roadTooClose } from "./placement.js";
import { finalizeDragPoints } from "./road-drag.js";
import { nextId, noteRoadErased, noteRoadsDrawn, recordRoadStroke, state } from "./state.js";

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

const BUILDING_GAP = 96;
const BUILDINGS_PER_STROKE = 3;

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

function leavesFrom(road, point) {
  if (distance(road.start, point) <= distance(road.end, point)) {
    return { x: road.end.x - road.start.x, y: road.end.y - road.start.y };
  }
  return { x: road.start.x - road.end.x, y: road.start.y - road.end.y };
}

function meetingDegrees(a, b, point) {
  const da = leavesFrom(a, point);
  const db = leavesFrom(b, point);
  const la = Math.hypot(da.x, da.y) || 1;
  const lb = Math.hypot(db.x, db.y) || 1;
  const dot = Math.max(-1, Math.min(1, (da.x * db.x + da.y * db.y) / (la * lb)));
  return (Math.acos(dot) * 180) / Math.PI;
}

function countsAsJunction(a, b, point) {
  const aEnd = distance(a.start, point) <= 1.5 || distance(a.end, point) <= 1.5;
  const bEnd = distance(b.start, point) <= 1.5 || distance(b.end, point) <= 1.5;
  if (!aEnd || !bEnd) {
    return true;
  }
  if (a.strokeId != null && a.strokeId === b.strokeId) {
    return false;
  }
  const turn = meetingDegrees(a, b, point);
  return turn >= 25 && turn <= 155;
}

function recomputeIntersections() {
  state.intersections.length = 0;
  const roadsSnapshot = [...state.roads];
  for (let i = 0; i < roadsSnapshot.length; i += 1) {
    for (let j = i + 1; j < roadsSnapshot.length; j += 1) {
      const a = roadsSnapshot[i];
      const b = roadsSnapshot[j];
      const p = segmentIntersection(a.start, a.end, b.start, b.end);
      if (!p || !countsAsJunction(a, b, p)) {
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
  const side = index % 2 === 0 ? 1 : -1;
  const candidate = findBuildingCenter(center, tangent, type, state.roads, state.buildings, side);
  if (!candidate) {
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

function closestPointOnSegment(point, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-8) {
    return { x: a.x, y: a.y };
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * abx + (point.y - a.y) * aby) / abLenSq));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

const SNAP_LIMIT = 26;

function alreadyJoined(point, roads) {
  return roads.some((road) => pointToSegmentDistance(point, road.start, road.end) <= 0.4);
}

function nearestVertex(point, roads, limit) {
  let best = null;
  let bestDist = limit;
  for (const road of roads) {
    for (const end of [road.start, road.end]) {
      const dist = distance(point, end);
      if (dist > 0.4 && dist <= bestDist) {
        bestDist = dist;
        best = { x: end.x, y: end.y };
      }
    }
  }
  return best;
}

function nearestOnRoad(point, roads, limit) {
  let best = null;
  let bestDist = limit;
  for (const road of roads) {
    const dist = pointToSegmentDistance(point, road.start, road.end);
    if (dist > 0.4 && dist <= bestDist) {
      bestDist = dist;
      best = closestPointOnSegment(point, road.start, road.end);
    }
  }
  return best;
}

function snapStaysOnStroke(origin, point, snapped) {
  const vx = point.x - origin.x;
  const vy = point.y - origin.y;
  const len = Math.hypot(vx, vy) || 1;
  const sx = snapped.x - origin.x;
  const sy = snapped.y - origin.y;
  const along = (sx * vx + sy * vy) / len;
  const cross = Math.abs(sx * vy - sy * vx) / len;
  return along >= len - 1 && cross <= 8 && distance(point, snapped) <= SNAP_LIMIT;
}

function snapPolylineEnds(points, roads) {
  if (points.length < 2 || roads.length === 0) {
    return;
  }
  for (const index of [0, points.length - 1]) {
    if (alreadyJoined(points[index], roads)) {
      continue;
    }
    const origin = points[index === 0 ? 1 : points.length - 2];
    const vertex = nearestVertex(points[index], roads, SNAP_LIMIT);
    const onRoad = nearestOnRoad(points[index], roads, SNAP_LIMIT);
    const snapped =
      (vertex && snapStaysOnStroke(origin, points[index], vertex) && vertex) ||
      (onRoad && snapStaysOnStroke(origin, points[index], onRoad) && onRoad);
    if (!snapped) {
      continue;
    }
    const next = points.map((point, pointIndex) => (pointIndex === index ? snapped : point));
    const keepsLength = next.every((point, pointIndex) => {
      if (pointIndex === 0) {
        return true;
      }
      const before = distance(points[pointIndex - 1], points[pointIndex]);
      const after = distance(next[pointIndex - 1], next[pointIndex]);
      return (
        before < ROAD_RULES.minLength ||
        (after >= ROAD_RULES.minLength && after <= before + SNAP_LIMIT)
      );
    });
    if (keepsLength) {
      points[index] = snapped;
    }
  }
}

export function previewRoadPoints(drag, roads = []) {
  const points = finalizeDragPoints(drag);
  if (points.length < 2) {
    return [];
  }
  let longEnough = false;
  for (let i = 0; i < points.length - 1; i += 1) {
    if (distance(points[i], points[i + 1]) >= ROAD_RULES.minLength) {
      longEnough = true;
      break;
    }
  }
  if (!longEnough) {
    return [];
  }

  snapPolylineEnds(points, roads);
  const kept = [points[0]];
  for (let i = 0; i < points.length - 1; i += 1) {
    if (distance(points[i], points[i + 1]) < ROAD_RULES.minLength) {
      break;
    }
    kept.push(points[i + 1]);
  }
  if (kept.length < 2) {
    return [];
  }
  if (roads.length > 0 && !chainTouches(kept, roads)) {
    return [];
  }
  return kept;
}

function chainTouches(points, roads) {
  for (let i = 0; i < points.length - 1; i += 1) {
    for (const road of roads) {
      if (segmentIntersection(points[i], points[i + 1], road.start, road.end)) {
        return true;
      }
      if (pointToSegmentDistance(points[i], road.start, road.end) <= 1.5) {
        return true;
      }
      if (pointToSegmentDistance(points[i + 1], road.start, road.end) <= 1.5) {
        return true;
      }
    }
  }
  return false;
}

function spawnBuildingsForRoad(road, limit) {
  let points = sampleAlongLine(road.start, road.end, BUILDING_GAP).filter(
    (point) => distance(point, road.start) > 14 && distance(point, road.end) > 14
  );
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
  for (let idx = 0; idx < points.length && added < limit; idx += 1) {
    if (maybePlaceBuilding(points[idx], tangent, idx)) {
      added += 1;
    }
  }
  return added;
}

function nearestRoadTangent(point) {
  let best = { x: 1, y: 0 };
  let bestDist = Infinity;
  for (const road of state.roads) {
    const dist = pointToSegmentDistance(point, road.start, road.end);
    if (dist < bestDist) {
      bestDist = dist;
      best = normalize({ x: road.end.x - road.start.x, y: road.end.y - road.start.y });
    }
  }
  return best;
}

function settleBuildings() {
  const zoom = 1.8;
  const kept = [];
  for (const building of state.buildings) {
    const box = buildingBox(building.center, building.w, building.h, zoom);
    const tight = buildingBox(building.center, building.w, building.h, 1);
    const blocked =
      roadTooClose(box, state.roads, zoom) ||
      roadTooClose(tight, state.roads, 1) ||
      kept.some((other) =>
        boxesOverlap(box, buildingBox(other.center, other.w, other.h, zoom), 4)
      );
    if (!blocked) {
      kept.push(building);
      continue;
    }
    const center = findBuildingCenter(
      building.center,
      nearestRoadTangent(building.center),
      { w: building.w, h: building.h },
      state.roads,
      kept,
      1,
      zoom
    );
    if (!center) {
      continue;
    }
    building.center = center;
    kept.push(building);
  }
  state.buildings.length = 0;
  state.buildings.push(...kept);
}

export function addRoad(start, end) {
  if (distance(start, end) < ROAD_RULES.minLength) {
    return { ok: false, buildingsAdded: 0 };
  }

  const road = {
    id: nextId("road"),
    start: { ...start },
    end: { ...end },
    strokeId: state.roadStrokes + 1,
    strokeTip: { x: end.x, y: end.y },
  };
  state.roads.push(road);
  recordRoadStroke();

  // Spawn against original geometry before intersection splits rewrite the road list.
  const buildingsAdded = spawnBuildingsForRoad(road, BUILDINGS_PER_STROKE);
  recomputeIntersections();
  settleBuildings();
  noteRoadsDrawn(1);

  return { ok: true, buildingsAdded, strokes: state.roadStrokes, segments: state.roads.length };
}

export function commitRoadDrag(drag) {
  const raw = finalizeDragPoints(drag);
  const points = previewRoadPoints(drag, state.roads);
  if (points.length < 2) {
    const longEnough = raw.some((point, index) => {
      return index > 0 && distance(raw[index - 1], point) >= ROAD_RULES.minLength;
    });
    return { ok: false, buildingsAdded: 0, reason: longEnough ? "detached" : "short" };
  }
  const parts = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    parts.push([points[i], points[i + 1]]);
  }

  const created = [];
  const strokeId = state.roadStrokes + 1;
  const tip = points[points.length - 1];
  for (const [start, end] of parts) {
    const road = {
      id: nextId("road"),
      start: { ...start },
      end: { ...end },
      strokeId,
      strokeTip: { x: tip.x, y: tip.y },
    };
    state.roads.push(road);
    created.push(road);
  }

  let buildingsAdded = 0;
  for (const road of created) {
    const room = BUILDINGS_PER_STROKE - buildingsAdded;
    if (room <= 0) {
      break;
    }
    buildingsAdded += spawnBuildingsForRoad(road, room);
  }
  recordRoadStroke();
  recomputeIntersections();
  settleBuildings();
  noteRoadsDrawn(parts.length);
  return { ok: true, buildingsAdded, strokes: state.roadStrokes, segments: state.roads.length };
}

export function roadAt(point, limit = 6) {
  if (!point) {
    return null;
  }
  let best = null;
  let bestDist = limit;
  for (const road of state.roads) {
    const dist = pointToSegmentDistance(point, road.start, road.end);
    if (dist <= bestDist) {
      best = road;
      bestDist = dist;
    }
  }
  return best;
}

export function eraseRoad(id) {
  const index = state.roads.findIndex((road) => road.id === id);
  if (index < 0) {
    return { ok: false, reason: "missing" };
  }
  state.roads.splice(index, 1);
  recomputeIntersections();
  noteRoadErased();
  return { ok: true, segments: state.roads.length };
}
