import { distance, quantizeDirection, segmentIntersection } from "./geometry.js";

const LOCK_LENGTH = 12;
const TURN_LATERAL = 10;

export const ROAD_DRAW = {
  baseWidth: 10,
  zoomScale: 0.55,
};

export function roadLineWidth(zoom) {
  return ROAD_DRAW.baseWidth * zoom * ROAD_DRAW.zoomScale;
}

function copyPoints(points) {
  return points.map((point) => ({ x: point.x, y: point.y }));
}

function headingOf(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function project(origin, heading, cursor) {
  return (
    (cursor.x - origin.x) * Math.cos(heading) + (cursor.y - origin.y) * Math.sin(heading)
  );
}

export function createRoadDrag(start) {
  return {
    points: [{ x: start.x, y: start.y }],
    heading: null,
    previewEnd: { x: start.x, y: start.y },
  };
}

export function updateRoadDrag(drag, cursor, snapDeg = 15) {
  const origin = drag.points[drag.points.length - 1];
  const points = copyPoints(drag.points);
  if (distance(origin, cursor) < 0.5) {
    return { points, heading: drag.heading, previewEnd: { x: origin.x, y: origin.y } };
  }

  if (drag.heading == null) {
    const snapped = quantizeDirection(origin, cursor, snapDeg);
    const len = distance(origin, snapped);
    return {
      points,
      heading: len >= LOCK_LENGTH ? headingOf(origin, snapped) : null,
      previewEnd: { x: snapped.x, y: snapped.y },
    };
  }

  const along = project(origin, drag.heading, cursor);
  const corner = {
    x: origin.x + Math.cos(drag.heading) * along,
    y: origin.y + Math.sin(drag.heading) * along,
  };
  const lateral = along <= 0 ? distance(origin, cursor) : distance(corner, cursor);

  if (along < LOCK_LENGTH && lateral >= TURN_LATERAL) {
    const snapped = quantizeDirection(origin, cursor, snapDeg);
    const len = distance(origin, snapped);
    return {
      points,
      heading: len >= LOCK_LENGTH ? headingOf(origin, snapped) : null,
      previewEnd: { x: snapped.x, y: snapped.y },
    };
  }

  if (lateral < TURN_LATERAL || along < LOCK_LENGTH) {
    const endLen = Math.max(0, along);
    return {
      points,
      heading: drag.heading,
      previewEnd: {
        x: origin.x + Math.cos(drag.heading) * endLen,
        y: origin.y + Math.sin(drag.heading) * endLen,
      },
    };
  }

  points.push(corner);
  const snapped = quantizeDirection(corner, cursor, snapDeg);
  return {
    points,
    heading: headingOf(corner, snapped),
    previewEnd: { x: snapped.x, y: snapped.y },
  };
}

export function finalizeDragPoints(drag) {
  const points = copyPoints(drag.points);
  const last = points[points.length - 1];
  if (drag.previewEnd && distance(last, drag.previewEnd) >= 0.5) {
    points.push({ x: drag.previewEnd.x, y: drag.previewEnd.y });
  }
  return points;
}

export function previewJunctions(drag, roads) {
  const points = finalizeDragPoints(drag);
  const joints = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    for (const road of roads) {
      const hit = segmentIntersection(points[i], points[i + 1], road.start, road.end);
      if (!hit) {
        continue;
      }
      if (joints.some((joint) => distance(joint, hit) < 2)) {
        continue;
      }
      joints.push(hit);
    }
  }
  return joints;
}
