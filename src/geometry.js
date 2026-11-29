export function worldToScreen(point, camera) {
  return {
    x: (point.x - point.y) * camera.zoom + camera.offsetX,
    y: (point.x + point.y) * camera.zoom * 0.5 + camera.offsetY,
  };
}

export function screenToWorld(point, camera) {
  const sx = (point.x - camera.offsetX) / camera.zoom;
  const sy = (point.y - camera.offsetY) / (camera.zoom * 0.5);
  return {
    x: (sx + sy) * 0.5,
    y: (sy - sx) * 0.5,
  };
}

export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function quantizeDirection(start, end, angleStepDeg = 15) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.001) {
    return end;
  }

  const angle = Math.atan2(dy, dx);
  const step = (angleStepDeg * Math.PI) / 180;
  const snapped = Math.round(angle / step) * step;
  return {
    x: start.x + Math.cos(snapped) * len,
    y: start.y + Math.sin(snapped) * len,
  };
}

export function pointToSegmentDistance(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-8) {
    return distance(p, a);
  }

  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
  const proj = { x: a.x + abx * t, y: a.y + aby * t };
  return distance(p, proj);
}

export function segmentIntersection(a1, a2, b1, b2) {
  const r = { x: a2.x - a1.x, y: a2.y - a1.y };
  const s = { x: b2.x - b1.x, y: b2.y - b1.y };
  const cross = r.x * s.y - r.y * s.x;
  if (Math.abs(cross) < 1e-8) {
    return null;
  }

  const qp = { x: b1.x - a1.x, y: b1.y - a1.y };
  const t = (qp.x * s.y - qp.y * s.x) / cross;
  const u = (qp.x * r.y - qp.y * r.x) / cross;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: a1.x + t * r.x,
      y: a1.y + t * r.y,
    };
  }
  return null;
}

export function sampleAlongLine(a, b, interval) {
  const len = distance(a, b);
  if (len < interval) {
    return [];
  }

  const count = Math.floor(len / interval);
  const dx = (b.x - a.x) / len;
  const dy = (b.y - a.y) / len;
  const out = [];

  for (let i = 1; i < count; i += 1) {
    out.push({
      x: a.x + dx * interval * i,
      y: a.y + dy * interval * i,
    });
  }

  return out;
}

export function normalize(v) {
  const len = Math.sqrt(v.x * v.x + v.y * v.y);
  if (len < 1e-8) {
    return { x: 0, y: 0 };
  }
  return { x: v.x / len, y: v.y / len };
}
