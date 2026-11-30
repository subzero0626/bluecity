import { UNLOCKABLES } from "./collect.js";
import { distance, pointToSegmentDistance } from "./geometry.js";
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
  } else if (footprintHitsRoad(center, spec.radius)) {
    return "road";
  }
  if (footprintHitsBuilding(center, spec.radius)) {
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
