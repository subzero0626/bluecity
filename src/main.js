import { addRoad, ROAD_RULES } from "./city.js";
import { quantizeDirection, screenToWorld, worldToScreen } from "./geometry.js";
import {
  canUndo,
  dropLastHistory,
  getProgress,
  loadState,
  pushHistory,
  resetState,
  saveState,
  state,
  undo,
} from "./state.js";

const canvas = document.getElementById("cityCanvas");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const saveBtn = document.getElementById("saveBtn");
const loadBtn = document.getElementById("loadBtn");
const clearBtn = document.getElementById("clearBtn");
const undoBtn = document.getElementById("undoBtn");
const metricRoads = document.getElementById("metricRoads");
const metricBuildings = document.getElementById("metricBuildings");
const metricIntersections = document.getElementById("metricIntersections");
const metricGoal = document.getElementById("metricGoal");

const camera = {
  offsetX: canvas.width * 0.5,
  offsetY: 120,
  zoom: 1.8,
};

const input = {
  drawingRoad: false,
  panning: false,
  dragStartWorld: null,
  dragCurrentWorld: null,
  panStartScreen: null,
  panStartOffset: null,
};

const BUILDING_FLASH_MS = 1200;

const textures = {
  groundTop: null,
  groundLeft: null,
  groundRight: null,
  house: null,
  market: null,
  office: null,
  park: null,
  road: null,
};

const TEXTURE_BY_TYPE = {
  house: "house",
  shop: "market",
  tower: "office",
};

function loadTextures() {
  const entries = [
    ["groundTop", "./assets/textures/flat-ground-top.png"],
    ["groundLeft", "./assets/textures/flat-ground-left.png"],
    ["groundRight", "./assets/textures/flat-ground-right.png"],
    ["house", "./assets/textures/flat-house.png"],
    ["market", "./assets/textures/flat-market.png"],
    ["office", "./assets/textures/flat-office.png"],
    ["park", "./assets/textures/flat-park.png"],
    ["road", "./assets/textures/flat-road.png"],
  ];
  return Promise.all(
    entries.map(
      ([key, src]) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            textures[key] = img;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = src;
        })
    )
  );
}

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#c44747" : "#2f9e5f";
}

function refreshHud() {
  const progress = getProgress();
  metricRoads.textContent = `도로 ${progress.roads} / ${progress.goals.roads}`;
  metricBuildings.textContent = `건물 ${progress.buildings} / ${progress.goals.buildings}`;
  metricIntersections.textContent = `교차로 ${progress.intersections} / ${progress.goals.intersections}`;

  metricRoads.className = progress.roadGoalMet ? "metric-met" : "metric-open";
  metricBuildings.className = progress.buildingGoalMet ? "metric-met" : "metric-open";
  metricIntersections.className = progress.intersectionGoalMet ? "metric-met" : "metric-open";

  const doneCount =
    Number(progress.roadGoalMet) +
    Number(progress.buildingGoalMet) +
    Number(progress.intersectionGoalMet);
  metricGoal.textContent =
    doneCount === 3
      ? "목표 달성! 도시 골격이 준비되었습니다."
      : `목표 진행 ${doneCount}/3 · 스냅 ${ROAD_RULES.snapDeg}° / 최소길이 ${ROAD_RULES.minLength}`;

  undoBtn.disabled = !canUndo();
}

function resizeCanvasToDisplaySize() {
  const w = Math.floor(window.innerWidth * window.devicePixelRatio);
  const h = Math.floor(window.innerHeight * window.devicePixelRatio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function drawGrid() {
  ctx.strokeStyle = "rgba(13, 42, 102, 0.12)";
  ctx.lineWidth = 1;

  for (let x = -600; x <= 600; x += 30) {
    const a = worldToScreen({ x, y: -600 }, camera);
    const b = worldToScreen({ x, y: 600 }, camera);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  for (let y = -600; y <= 600; y += 30) {
    const a = worldToScreen({ x: -600, y }, camera);
    const b = worldToScreen({ x: 600, y }, camera);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

function drawRoad(start, end, color = "#8b949e", width = 10) {
  const s = worldToScreen(start, camera);
  const e = worldToScreen(end, camera);
  ctx.strokeStyle = color === "#8b949e" ? fillPatternOrColor(textures.road, color) : color;
  ctx.lineWidth = width * camera.zoom;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(e.x, e.y);
  ctx.stroke();
}

function shade(hex, factor) {
  const n = hex.replace("#", "");
  const r = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

function fillPatternOrColor(img, fallback) {
  if (img) {
    const pattern = ctx.createPattern(img, "repeat");
    if (pattern) {
      return pattern;
    }
  }
  return fallback;
}

function drawIsoBuilding(b, pulse) {
  const scale = camera.zoom * pulse;
  const halfW = b.w * 0.55 * scale;
  const halfD = b.h * 0.45 * scale;
  const height = Math.max(b.w, b.h) * 0.9 * scale;
  const textureKey = TEXTURE_BY_TYPE[b.type] || "house";
  const topFill = fillPatternOrColor(textures[textureKey], b.color);
  const leftFill = shade(b.color, 0.78);
  const rightFill = shade(b.color, 0.92);

  // isometric prism: top / left / right faces
  ctx.beginPath();
  ctx.moveTo(0, -halfD - height);
  ctx.lineTo(halfW, -height);
  ctx.lineTo(0, halfD - height);
  ctx.lineTo(-halfW, -height);
  ctx.closePath();
  ctx.fillStyle = topFill;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-halfW, -height);
  ctx.lineTo(0, halfD - height);
  ctx.lineTo(0, halfD);
  ctx.lineTo(-halfW, 0);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(halfW, -height);
  ctx.lineTo(0, halfD - height);
  ctx.lineTo(0, halfD);
  ctx.lineTo(halfW, 0);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();
}

function drawTreeNear(center, seed) {
  const scale = camera.zoom;
  const ox = ((seed % 5) - 2) * 4 * scale;
  const oy = ((seed % 3) - 1) * 3 * scale;
  ctx.save();
  ctx.translate(center.x + ox, center.y + oy);
  ctx.fillStyle = shade("#8b5a2b", 0.95);
  ctx.fillRect(-1.2 * scale, 0, 2.4 * scale, 5 * scale);
  ctx.fillStyle = fillPatternOrColor(textures.park, "#68c56a");
  ctx.beginPath();
  ctx.arc(0, -2 * scale, 5.5 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBuildings() {
  const now = Date.now();
  for (const b of state.buildings) {
    const center = worldToScreen(b.center, camera);
    const age = b.spawnedAt == null ? BUILDING_FLASH_MS : now - b.spawnedAt;
    const flashing = age < BUILDING_FLASH_MS;
    const pulse = flashing ? 1 + Math.sin((age / BUILDING_FLASH_MS) * Math.PI * 4) * 0.18 : 1;

    if (b.type === "house") {
      drawTreeNear(center, b.id.length + Math.floor(b.center.x));
    }

    ctx.save();
    ctx.translate(center.x, center.y);
    drawIsoBuilding(b, pulse);
    if (flashing) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      const scale = camera.zoom * pulse;
      const halfW = b.w * 0.55 * scale;
      const halfD = b.h * 0.45 * scale;
      const height = Math.max(b.w, b.h) * 0.9 * scale;
      ctx.beginPath();
      ctx.moveTo(0, -halfD - height);
      ctx.lineTo(halfW, -height);
      ctx.lineTo(halfW, 0);
      ctx.lineTo(0, halfD);
      ctx.lineTo(-halfW, 0);
      ctx.lineTo(-halfW, -height);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawIntersections() {
  for (const ix of state.intersections) {
    const p = worldToScreen(ix.point, camera);
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4 * camera.zoom, 0, Math.PI * 2);
    ctx.fill();
  }
}

function draw() {
  resizeCanvasToDisplaySize();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();
  drawBuildings();

  for (const road of state.roads) {
    drawRoad(road.start, road.end);
  }

  if (input.drawingRoad && input.dragStartWorld && input.dragCurrentWorld) {
    drawRoad(input.dragStartWorld, input.dragCurrentWorld, "#2d6bff", 6);
  }

  drawIntersections();
  requestAnimationFrame(draw);
}

function getScreenPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * window.devicePixelRatio;
  const y = (event.clientY - rect.top) * window.devicePixelRatio;
  return { x, y };
}

function performUndo() {
  const ok = undo();
  if (!ok) {
    setStatus("되돌릴 작업이 없습니다.", true);
  } else {
    setStatus("마지막 작업을 되돌렸습니다.");
  }
  refreshHud();
}

canvas.addEventListener("contextmenu", (event) => event.preventDefault());

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 2) {
    input.panning = true;
    input.panStartScreen = getScreenPoint(event);
    input.panStartOffset = { x: camera.offsetX, y: camera.offsetY };
    return;
  }

  if (event.button !== 0) {
    return;
  }

  const screen = getScreenPoint(event);
  const world = screenToWorld(screen, camera);
  input.drawingRoad = true;
  input.dragStartWorld = world;
  input.dragCurrentWorld = world;
});

canvas.addEventListener("mousemove", (event) => {
  const screen = getScreenPoint(event);

  if (input.panning && input.panStartScreen && input.panStartOffset) {
    camera.offsetX = input.panStartOffset.x + (screen.x - input.panStartScreen.x);
    camera.offsetY = input.panStartOffset.y + (screen.y - input.panStartScreen.y);
    return;
  }

  if (!input.drawingRoad || !input.dragStartWorld) {
    return;
  }

  const world = screenToWorld(screen, camera);
  input.dragCurrentWorld = quantizeDirection(
    input.dragStartWorld,
    world,
    ROAD_RULES.snapDeg
  );
});

window.addEventListener("mouseup", (event) => {
  if (event.button === 2) {
    input.panning = false;
    return;
  }

  if (!input.drawingRoad || !input.dragStartWorld || !input.dragCurrentWorld) {
    return;
  }

  pushHistory();
  const result = addRoad(input.dragStartWorld, input.dragCurrentWorld);
  if (!result.ok) {
    dropLastHistory();
    setStatus(
      `도로 길이가 너무 짧습니다. (최소 ${ROAD_RULES.minLength}, 스냅 ${ROAD_RULES.snapDeg}°)`,
      true
    );
  } else if (result.buildingsAdded > 0) {
    setStatus(`도로 생성 · 건물 ${result.buildingsAdded}개 자동 배치`);
  } else {
    setStatus("도로 생성 · 건물 배치 공간 부족 (다른 각도/길이 시도)");
  }

  input.drawingRoad = false;
  input.dragStartWorld = null;
  input.dragCurrentWorld = null;
  refreshHud();
});

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const before = screenToWorld(getScreenPoint(event), camera);
    const delta = Math.sign(event.deltaY);
    const nextZoom = Math.max(0.5, Math.min(4, camera.zoom * (delta > 0 ? 0.92 : 1.08)));
    camera.zoom = nextZoom;
    const after = worldToScreen(before, camera);
    const pointer = getScreenPoint(event);
    camera.offsetX += pointer.x - after.x;
    camera.offsetY += pointer.y - after.y;
  },
  { passive: false }
);

window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    performUndo();
  }
});

saveBtn.addEventListener("click", () => {
  const result = saveState();
  if (!result.ok && result.reason === "empty_overwrite") {
    setStatus("빈 월드는 기존 세이브를 덮어쓰지 않습니다.", true);
    return;
  }
  setStatus("로컬 저장 완료");
});

loadBtn.addEventListener("click", () => {
  const ok = loadState();
  setStatus(ok ? "불러오기 완료" : "저장된 데이터가 없습니다.", !ok);
  refreshHud();
});

clearBtn.addEventListener("click", () => {
  pushHistory();
  resetState();
  setStatus("초기화 완료 (Undo로 복구 가능)");
  refreshHud();
});

undoBtn.addEventListener("click", () => {
  performUndo();
});

setStatus(`준비 완료 · 스냅 ${ROAD_RULES.snapDeg}° / 최소길이 ${ROAD_RULES.minLength}`);
refreshHud();
loadTextures();
draw();
