import { bridgeFootprints } from "./bridge-visual.js";
import { UNLOCKABLES } from "./collect.js";
import { distance, pointToSegmentDistance } from "./geometry.js";
import { boxesOverlap, buildingBox, findBuildingCenter } from "./placement.js";
import { nextId, state } from "./state.js";

const ROAD_HALF_WIDTH = 6;

export const DECORATIONS = [
  { kind: "tree", label: "나무", radius: 9, color: "#2f9a45", trunk: "#8a5a32" },
  { kind: "park", label: "공원", radius: 16, color: "#67b85a", accent: "#3e8f45" },
  { kind: "fountain", label: "분수", radius: 11, color: "#3ec6c6", stone: "#d7d0c4", jet: "#e7fbff" },
];

let draft = null;

export function getDecorationSpec(kind) {
  return (
    DECORATIONS.find((spec) => spec.kind === kind) ??
    UNLOCKABLES.find((spec) => spec.kind === kind) ??
    null
  );
}

function isLocked(kind) {
  return UNLOCKABLES.some((spec) => spec.kind === kind) && !state.ownedKinds.includes(kind);
}

export function beginPlacement(kind) {
  const spec = getDecorationSpec(kind);
  if (!spec) {
    draft = null;
    return { ok: false, reason: "unknown_kind" };
  }
  if (isLocked(kind)) {
    draft = null;
    return { ok: false, reason: "locked" };
  }
  draft = { kind: spec.kind };
  return { ok: true, kind: spec.kind };
}

export function cancelPlacement() {
  const had = draft != null;
  draft = null;
  return had;
}

export function getPlacement() {
  return draft ? { kind: draft.kind } : null;
}

function footprintHitsRoad(center, radius) {
  const limit = ROAD_HALF_WIDTH + radius * 0.65;
  return state.roads.some(
    (road) => pointToSegmentDistance(center, road.start, road.end) < limit
  );
}

function footprintHitsBuilding(center, radius) {
  return state.buildings.some((building) => {
    const reach = Math.max(building.w, building.h) * 0.45 + radius * 0.65;
    return distance(center, building.center) < reach;
  });
}

function footprintHitsDecoration(center, radius, ignoreId) {
  return state.decorations.some((decoration) => {
    if (ignoreId && decoration.id === ignoreId) {
      return false;
    }
    const other = getDecorationSpec(decoration.kind);
    const reach = radius + (other?.radius ?? decoration.radius ?? 4) * 0.8;
    return distance(center, decoration.center) < reach;
  });
}

const BRIDGE_ZOOMS = [1, 1.8];

function nearestRoadTangent(point) {
  let best = { x: 1, y: 0 };
  let bestDist = Infinity;
  for (const road of state.roads) {
    const dist = pointToSegmentDistance(point, road.start, road.end);
    if (dist < bestDist) {
      bestDist = dist;
      const len = Math.hypot(road.end.x - road.start.x, road.end.y - road.start.y) || 1;
      best = {
        x: (road.end.x - road.start.x) / len,
        y: (road.end.y - road.start.y) / len,
      };
    }
  }
  return best;
}

function bridgeForbidden(center, spec) {
  return BRIDGE_ZOOMS.map((zoom) => ({
    zoom,
    boxes: bridgeFootprints(center, spec, state.roads, zoom),
  }));
}

function buildingHitsBridge(building, forbidden) {
  return forbidden.some((ban) => {
    const box = buildingBox(building.center, building.w, building.h, ban.zoom);
    return ban.boxes.some((foot) => boxesOverlap(box, foot, 2));
  });
}

function planBridgeClearance(center, spec) {
  const forbidden = bridgeForbidden(center, spec);
  const moving = state.buildings.filter((building) => buildingHitsBridge(building, forbidden));
  const placed = state.buildings.filter((building) => !moving.includes(building));
  const plan = [];
  for (const building of moving) {
    const next = findBuildingCenter(
      building.center,
      nearestRoadTangent(building.center),
      { w: building.w, h: building.h },
      state.roads,
      placed,
      1,
      1.8,
      forbidden
    );
    if (!next) {
      return null;
    }
    plan.push({ building, next });
    placed.push({ ...building, center: next });
  }
  return plan;
}

function applyBridgeClearance(center, spec) {
  const plan = planBridgeClearance(center, spec);
  if (!plan) {
    return false;
  }
  for (const step of plan) {
    step.building.center = step.next;
  }
  return true;
}

export function placementBlockReason(kind, center, ignoreId = null) {
  const spec = getDecorationSpec(kind);
  if (!spec) {
    return "unknown_kind";
  }
  if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
    return "invalid_point";
  }
  if (spec.kind === "bridge") {
    const crosses = state.roads.some(
      (road) => pointToSegmentDistance(center, road.start, road.end) <= 8
    );
    if (!crosses) {
      return "needs_road";
    }
    if (!planBridgeClearance(center, spec)) {
      return "building";
    }
  } else if (footprintHitsRoad(center, spec.radius)) {
    return "road";
  }
  if (spec.kind !== "bridge" && footprintHitsBuilding(center, spec.radius)) {
    return "building";
  }
  if (footprintHitsDecoration(center, spec.radius, ignoreId)) {
    return "overlap";
  }
  return null;
}

export function commitPlacement(center) {
  if (!draft) {
    return { ok: false, reason: "no_draft" };
  }
  const reason = placementBlockReason(draft.kind, center);
  if (reason) {
    return { ok: false, reason };
  }
  const spec = getDecorationSpec(draft.kind);
  if (spec.kind === "bridge" && !applyBridgeClearance(center, spec)) {
    return { ok: false, reason: "building" };
  }
  const decoration = {
    id: nextId("deco"),
    kind: spec.kind,
    center: { x: center.x, y: center.y },
    radius: spec.radius,
    color: spec.color,
  };
  state.decorations.push(decoration);
  return { ok: true, decoration };
}

export function moveDecoration(id, center) {
  const decoration = state.decorations.find((item) => item.id === id);
  if (!decoration) {
    return { ok: false, reason: "missing" };
  }
  const reason = placementBlockReason(decoration.kind, center, id);
  if (reason) {
    return { ok: false, reason };
  }
  const spec = getDecorationSpec(decoration.kind);
  if (spec?.kind === "bridge" && !applyBridgeClearance(center, spec)) {
    return { ok: false, reason: "building" };
  }
  decoration.center = { x: center.x, y: center.y };
  return { ok: true, decoration };
}

export function deleteDecoration(id) {
  const index = state.decorations.findIndex((item) => item.id === id);
  if (index < 0) {
    return false;
  }
  state.decorations.splice(index, 1);
  return true;
}

export function decorationAt(point) {
  if (!point) {
    return null;
  }
  let found = null;
  let best = Infinity;
  for (const decoration of state.decorations) {
    const spec = getDecorationSpec(decoration.kind);
    const radius = (spec?.radius ?? decoration.radius ?? 4) * 1.25;
    const dist = distance(point, decoration.center);
    if (dist <= radius && dist < best) {
      best = dist;
      found = decoration;
    }
  }
  return found;
}
