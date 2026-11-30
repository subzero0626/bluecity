import { distance, quantizeDirection, segmentIntersection } from "./geometry.js";

const LOCK_LENGTH = 12;
const TURN_ANGLE = (32 * Math.PI) / 180;

function angleBetween(a, b) {
  let delta = Math.abs(a - b) % (Math.PI * 2);
  if (delta > Math.PI) {
    delta = Math.PI * 2 - delta;
  }
  return delta;
}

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

  const snapped = quantizeDirection(origin, cursor, snapDeg);
  const length = distance(origin, snapped);
  if (drag.heading == null) {
    return {
      points,
      heading: length >= LOCK_LENGTH ? headingOf(origin, snapped) : null,
      previewEnd: { x: snapped.x, y: snapped.y },
    };
  }

  const rawHeading = headingOf(origin, cursor);
  if (angleBetween(rawHeading, drag.heading) < TURN_ANGLE) {
    const along = Math.max(0, project(origin, drag.heading, cursor));
    return {
      points,
      heading: drag.heading,
      previewEnd: {
        x: origin.x + Math.cos(drag.heading) * along,
        y: origin.y + Math.sin(drag.heading) * along,
      },
    };
  }

  const along = project(origin, drag.heading, cursor);
  if (along < LOCK_LENGTH) {
    return {
      points,
      heading: length >= LOCK_LENGTH ? headingOf(origin, snapped) : null,
      previewEnd: { x: snapped.x, y: snapped.y },
    };
  }

  const corner = {
    x: origin.x + Math.cos(drag.heading) * along,
    y: origin.y + Math.sin(drag.heading) * along,
  };
  points.push(corner);
  const next = quantizeDirection(corner, cursor, snapDeg);
  return {
    points,
    heading: headingOf(corner, next),
    previewEnd: { x: next.x, y: next.y },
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
