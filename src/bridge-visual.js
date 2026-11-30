import { worldToScreen } from "./geometry.js";

const SHAPE = {
  halfSpan: 1.35,
  towerWidth: 0.28,
  towerTop: 1.9,
  towerBelow: 0.24,
  deckThick: 0.52,
  deckCenter: -1.02,
  cableDrop: 1.2,
  cableWidth: 0.07,
};

function cameraAt(zoom) {
  return { zoom, offsetX: 0, offsetY: 0 };
}

function boundsOf(points, pad = 0) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

function curvePoint(start, control, end, t) {
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  };
}

export function bridgeLocal(spec, zoom, deckAngle = 0) {
  const r = spec.radius * (spec.drawScale || 1) * zoom;
  const halfSpan = r * SHAPE.halfSpan;
  const towerW = r * SHAPE.towerWidth;
  const towerTop = r * SHAPE.towerTop;
  const towerBelow = r * SHAPE.towerBelow;
  const deckThick = r * SHAPE.deckThick;
  const deckCenterY = r * SHAPE.deckCenter;
  const deckTop = deckCenterY - deckThick / 2;
  const deckBottom = deckCenterY + deckThick / 2;
  const cableWidth = Math.max(2, r * SHAPE.cableWidth);
  const alongX = Math.cos(deckAngle);
  const alongY = Math.sin(deckAngle);
  const left = { x: -alongX * halfSpan, y: -alongY * halfSpan };
  const right = { x: alongX * halfSpan, y: alongY * halfSpan };
  const cableStart = { x: left.x, y: left.y - towerTop };
  const cableEnd = { x: right.x, y: right.y - towerTop };
  const cableControl = {
    x: (cableStart.x + cableEnd.x) / 2,
    y: (cableStart.y + cableEnd.y) / 2 + r * SHAPE.cableDrop,
  };
  const sideX = -alongY;
  const sideY = alongX;
  const deckCorners = [];
  for (const along of [-halfSpan, halfSpan]) {
    for (const side of [-deckThick / 2, deckThick / 2]) {
      deckCorners.push({
        x: alongX * along + sideX * side,
        y: alongY * along + sideY * side + deckCenterY,
      });
    }
  }
  const cableSamples = [];
  for (let i = 0; i <= 10; i += 1) {
    cableSamples.push(curvePoint(cableStart, cableControl, cableEnd, i / 10));
  }
  const hangers = [0.18, 0.36, 0.5, 0.64, 0.82].map((t) => {
    const cable = curvePoint(cableStart, cableControl, cableEnd, t);
    return {
      x: cable.x,
      y: cable.y,
      deckX: left.x + (right.x - left.x) * t + sideX * deckTop,
      deckY: left.y + (right.y - left.y) * t + sideY * deckTop,
    };
  });
  const towerPad = towerW * 0.3;
  const boxes = [
    {
      minX: left.x - towerW / 2 - towerPad,
      maxX: left.x + towerW / 2 + towerPad,
      minY: left.y - towerTop - towerPad,
      maxY: left.y + towerBelow,
    },
    {
      minX: right.x - towerW / 2 - towerPad,
      maxX: right.x + towerW / 2 + towerPad,
      minY: right.y - towerTop - towerPad,
      maxY: right.y + towerBelow,
    },
    boundsOf(deckCorners, r * 0.04),
    boundsOf(cableSamples, cableWidth),
  ];
  return {
    r,
    halfSpan,
    towerW,
    towerTop,
    towerBelow,
    deckThick,
    deckCenterY,
    deckTop,
    deckBottom,
    cableWidth,
    deckAngle,
    left,
    right,
    cableStart,
    cableControl,
    cableEnd,
    hangers,
    boxes,
  };
}

export function bridgeFootprints(center, spec, _roads, zoom) {
  const local = bridgeLocal(spec, zoom, 0);
  const origin = worldToScreen(center, cameraAt(zoom));
  return local.boxes.map((box) => ({
    minX: box.minX + origin.x,
    maxX: box.maxX + origin.x,
    minY: box.minY + origin.y,
    maxY: box.maxY + origin.y,
  }));
}

export function paintBridge(ctx, layout, spec) {
  ctx.save();
  ctx.rotate(layout.deckAngle);
  ctx.fillStyle = spec.color;
  ctx.fillRect(-layout.halfSpan, layout.deckTop, layout.halfSpan * 2, layout.deckThick);
  ctx.fillStyle = "#8a7b68";
  ctx.fillRect(-layout.halfSpan, layout.deckTop + layout.deckThick * 0.58, layout.halfSpan * 2, layout.deckThick * 0.42);
  ctx.restore();

  ctx.fillStyle = spec.tower || "#8d8a84";
  for (const end of [layout.left, layout.right]) {
    ctx.fillRect(
      end.x - layout.towerW / 2,
      end.y - layout.towerTop,
      layout.towerW,
      layout.towerTop + layout.towerBelow
    );
    ctx.fillRect(
      end.x - layout.towerW * 0.8,
      end.y - layout.towerTop - layout.towerW * 0.42,
      layout.towerW * 1.6,
      layout.towerW * 0.42
    );
  }

  ctx.strokeStyle = spec.cable || "#5c6570";
  ctx.lineWidth = layout.cableWidth;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(layout.cableStart.x, layout.cableStart.y);
  ctx.quadraticCurveTo(layout.cableControl.x, layout.cableControl.y, layout.cableEnd.x, layout.cableEnd.y);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.5, layout.cableWidth * 0.45);
  for (const hanger of layout.hangers) {
    ctx.beginPath();
    ctx.moveTo(hanger.x, hanger.y);
    ctx.lineTo(hanger.deckX, hanger.deckY);
    ctx.stroke();
  }
}
