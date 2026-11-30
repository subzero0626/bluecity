import { distance, normalize } from "./geometry.js";

export const MARKINGS = {
  dash: 6,
  gap: 4,
  freeInset: 3,
  junctionInset: 18,
  crossOffset: 6,
  stripeCount: 4,
  stripeGap: 3.2,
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

function headingBetween(point, tip) {
  return Math.atan2(tip.y - point.y, tip.x - point.x);
}

function smallestTurn(a, b) {
  let turn = Math.abs(a - b) % (Math.PI * 2);
  if (turn > Math.PI) {
    turn = Math.PI * 2 - turn;
  }
  return turn;
}

function undirectedDelta(heading, axis) {
  let turn = Math.abs(heading - axis) % Math.PI;
  if (turn > Math.PI / 2) {
    turn = Math.PI - turn;
  }
  return turn;
}

function screenStraightness(heading) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const ang = Math.abs(Math.atan2((c + s) * 0.5, c - s));
  const toHorizontal = Math.min(ang, Math.PI - ang);
  const toVertical = Math.abs(Math.PI / 2 - ang);
  return Math.min(toHorizontal, toVertical);
}

function straightCrossAxes(point, arms) {
  const headings = arms.map((arm) => headingBetween(point, arm.tip));
  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < headings.length; i += 1) {
    for (let j = i + 1; j < headings.length; j += 1) {
      const degrees = (smallestTurn(headings[i], headings[j]) * 180) / Math.PI;
      if (degrees < 70 || degrees > 110) {
        continue;
      }
      const score = screenStraightness(headings[i]) + screenStraightness(headings[j]);
      if (score < bestScore) {
        bestScore = score;
        best = [headings[i], headings[j]];
      }
    }
  }
  return best;
}

function liesOnCross(heading, axes) {
  const limit = (22 * Math.PI) / 180;
  return axes.some((axis) => undirectedDelta(heading, axis) <= limit);
}

export function junctionNeedsCrosswalk(point, arms) {
  if (arms.length < 2) {
    return false;
  }
  const headings = arms.map((arm) => headingBetween(point, arm.tip));
  for (let i = 0; i < headings.length; i += 1) {
    for (let j = i + 1; j < headings.length; j += 1) {
      let turn = Math.abs(headings[i] - headings[j]) % (Math.PI * 2);
      if (turn > Math.PI) {
        turn = Math.PI * 2 - turn;
      }
      const degrees = (turn * 180) / Math.PI;
      if (degrees > 25 && degrees < 155) {
        return true;
      }
    }
  }
  return false;
}

function nearStraighterCross(intersection, intersections, roads) {
  const arms = armsAt(intersection.point, roads);
  for (const other of intersections) {
    if (other.id === intersection.id) {
      continue;
    }
    if (distance(other.point, intersection.point) > 48) {
      continue;
    }
    const otherArms = armsAt(other.point, roads);
    const axes = straightCrossAxes(other.point, otherArms);
    if (!axes || otherArms.length < 4) {
      continue;
    }
    const offAxis = arms.some(
      (arm) => !liesOnCross(headingBetween(intersection.point, arm.tip), axes)
    );
    if (offAxis) {
      return true;
    }
  }
  return false;
}

export function crosswalksFor(intersections, roads) {
  const packs = [];
  for (const intersection of intersections) {
    const arms = armsAt(intersection.point, roads);
    if (!junctionNeedsCrosswalk(intersection.point, arms)) {
      continue;
    }
    if (nearStraighterCross(intersection, intersections, roads)) {
      continue;
    }
    const axes = straightCrossAxes(intersection.point, arms);
    for (const arm of arms) {
      if (axes && !liesOnCross(headingBetween(intersection.point, arm.tip), axes)) {
        continue;
      }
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
