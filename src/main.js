import { addRoad } from "./city.js";
import { quantizeDirection, screenToWorld, worldToScreen } from "./geometry.js";
import { loadState, resetState, saveState, state } from "./state.js";

const canvas = document.getElementById("cityCanvas");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const saveBtn = document.getElementById("saveBtn");
const loadBtn = document.getElementById("loadBtn");
const clearBtn = document.getElementById("clearBtn");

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

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#ff7b72" : "#7ee787";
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
  ctx.strokeStyle = "#1f2833";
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
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(e.x, e.y);
  ctx.stroke();
}

function drawBuildings() {
  for (const b of state.buildings) {
    const center = worldToScreen(b.center, camera);
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(b.rotation + Math.PI * 0.25);
    ctx.fillStyle = b.color;
    ctx.fillRect(-b.w * 0.5, -b.h * 0.5, b.w, b.h);
    ctx.restore();
  }
}

function drawIntersections() {
  for (const ix of state.intersections) {
    const p = worldToScreen(ix.point, camera);
    ctx.fillStyle = "#f2cc60";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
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
    drawRoad(input.dragStartWorld, input.dragCurrentWorld, "#58a6ff", 6);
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
  input.dragCurrentWorld = quantizeDirection(input.dragStartWorld, world, 15);
});

window.addEventListener("mouseup", (event) => {
  if (event.button === 2) {
    input.panning = false;
    return;
  }

  if (!input.drawingRoad || !input.dragStartWorld || !input.dragCurrentWorld) {
    return;
  }

  const ok = addRoad(input.dragStartWorld, input.dragCurrentWorld);
  setStatus(ok ? "도로를 생성했습니다." : "도로 길이가 너무 짧습니다.", !ok);
  input.drawingRoad = false;
  input.dragStartWorld = null;
  input.dragCurrentWorld = null;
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

saveBtn.addEventListener("click", () => {
  saveState();
  setStatus("로컬 저장 완료");
});

loadBtn.addEventListener("click", () => {
  const ok = loadState();
  setStatus(ok ? "불러오기 완료" : "저장된 데이터가 없습니다.", !ok);
});

clearBtn.addEventListener("click", () => {
  resetState();
  setStatus("초기화 완료");
});

setStatus("준비 완료");
draw();
