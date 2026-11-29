import { addRoad, ROAD_RULES } from "./city.js";
import { quantizeDirection, screenToWorld, worldToScreen } from "./geometry.js";
import {
  advanceGoalStage,
  canUndo,
  dropLastHistory,
  getProgress,
  listSaves,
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
const saveStatusEl = document.getElementById("saveStatus");
const toastEl = document.getElementById("toast");
const saveBtn = document.getElementById("saveBtn");
const clearBtn = document.getElementById("clearBtn");
const undoBtn = document.getElementById("undoBtn");
const saveNameEl = document.getElementById("saveName");
const saveListEl = document.getElementById("saveList");
const metricRoads = document.getElementById("metricRoads");
const metricBuildings = document.getElementById("metricBuildings");
const metricIntersections = document.getElementById("metricIntersections");
const metricGoal = document.getElementById("metricGoal");
const metricSegments = document.getElementById("metricSegments");
const stageLabelEl = document.getElementById("stageLabel");
const barRoads = document.getElementById("barRoads");
const barBuildings = document.getElementById("barBuildings");
const barIntersections = document.getElementById("barIntersections");
const modeChipEl = document.getElementById("modeChip");
const modeHintEl = document.getElementById("modeHint");
const hudEl = document.querySelector(".hud.panel");
const hudToggleBtn = document.getElementById("hudToggleBtn");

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
const STYLE = getComputedStyle(document.documentElement);
const COLOR_GRID = STYLE.getPropertyValue("--world-grid").trim() || "#243049";
const COLOR_ROAD = STYLE.getPropertyValue("--road").trim() || "#9aa8bd";
const COLOR_ROAD_PREVIEW = STYLE.getPropertyValue("--road-preview").trim() || "#2d6bff";
const COLOR_INTERSECTION = STYLE.getPropertyValue("--intersection").trim() || "#f2cc60";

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

let toastTimer = null;

function showToast(message, type = "info") {
  toastEl.hidden = false;
  toastEl.textContent = message;
  toastEl.className = `toast is-${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 1800);
}

function setStatus(message, type = "ok") {
  statusEl.textContent = message;
  statusEl.className = `status-line is-${type}`;
}

function setSaveStatus(message, isError = false) {
  saveStatusEl.textContent = message;
  saveStatusEl.className = `save-status${isError ? " is-err" : ""}`;
}

function setModeUI(mode) {
  // idle | draw | pan
  if (mode === "draw") {
    modeChipEl.textContent = "도로 그리는 중";
    modeChipEl.className = "chip chip--mode is-draw";
    modeHintEl.textContent = "손을 떼면 도로가 놓입니다.";
  } else if (mode === "pan") {
    modeChipEl.textContent = "화면 이동";
    modeChipEl.className = "chip chip--mode is-pan";
    modeHintEl.textContent = "우클릭 드래그로 캔버스를 옮깁니다.";
  } else {
    modeChipEl.textContent = "도로 그리기";
    modeChipEl.className = "chip chip--mode";
    modeHintEl.textContent = "좌클릭으로 도로 · 우클릭으로 이동 · 휠로 확대";
  }
}

function fillProgressBar(barEl, rowEl, value, goal, met) {
  const pct = Math.min(100, Math.round((value / goal) * 100));
  barEl.style.width = `${pct}%`;
  rowEl.classList.toggle("is-complete", met);
}

function renderSaveList(newestId = null) {
  const saves = listSaves();
  saveListEl.innerHTML = "";
  if (saves.length === 0) {
    const empty = document.createElement("li");
    empty.className = "save-empty";
    empty.textContent = "아직 보관한 도시가 없습니다";
    saveListEl.appendChild(empty);
    return;
  }

  saves.forEach((save) => {
    const item = document.createElement("li");
    if (newestId && save.id === newestId) {
      item.classList.add("is-newest");
    }
    const meta = document.createElement("div");
    meta.className = "save-meta";
    const title = document.createElement("strong");
    title.textContent = save.name;
    const time = document.createElement("span");
    time.textContent = save.time || "";
    meta.append(title, time);

    const load = document.createElement("button");
    load.type = "button";
    load.className = "btn";
    load.innerHTML = `<img class="icon" src="./assets/icons/load.svg" alt="" />불러오기`;
    load.addEventListener("click", () => {
      const result = loadState(save.id);
      if (!result) {
        setStatus("불러올 도시가 없습니다.", "err");
        setSaveStatus("불러오기 실패", true);
        showToast("불러올 도시가 없습니다", "err");
        return;
      }
      setStatus(`불러오기 완료 · ${result.name}`, "ok");
      setSaveStatus(`불러옴 · ${result.name}`);
      showToast(`불러옴 · ${result.name}`, "ok");
      refreshHud();
    });
    item.append(meta, load);
    saveListEl.appendChild(item);
  });
}

function refreshHud() {
  const progress = getProgress();
  metricRoads.textContent = `${progress.roads} / ${progress.goals.roads}`;
  metricBuildings.textContent = `${progress.buildings} / ${progress.goals.buildings}`;
  metricIntersections.textContent = `${progress.intersections} / ${progress.goals.intersections}`;
  stageLabelEl.textContent = progress.stageLabel;
  metricSegments.textContent = `길 ${progress.segments} · 도로는 드래그 ${progress.roads}회`;

  fillProgressBar(
    barRoads,
    metricRoads.closest(".progress-row"),
    progress.roads,
    progress.goals.roads,
    progress.roadGoalMet
  );
  fillProgressBar(
    barBuildings,
    metricBuildings.closest(".progress-row"),
    progress.buildings,
    progress.goals.buildings,
    progress.buildingGoalMet
  );
  fillProgressBar(
    barIntersections,
    metricIntersections.closest(".progress-row"),
    progress.intersections,
    progress.goals.intersections,
    progress.intersectionGoalMet
  );

  const doneCount =
    Number(progress.roadGoalMet) +
    Number(progress.buildingGoalMet) +
    Number(progress.intersectionGoalMet);
  if (progress.stageComplete && progress.isFinalStage) {
    metricGoal.textContent = "도시의 골격이 완성되었습니다";
    metricGoal.className = "goal-line is-complete";
  } else if (progress.stageComplete && progress.nextStage) {
    metricGoal.textContent = `이 단계를 마쳤습니다 · 다음 ${progress.nextStage.label}`;
    metricGoal.className = "goal-line is-complete";
  } else {
    metricGoal.textContent = `채운 항목 ${doneCount} / 3`;
    metricGoal.className = "goal-line";
  }

  undoBtn.disabled = !canUndo();
  renderSaveList();
}

function maybeAdvanceStage() {
  const before = getProgress();
  if (!before.stageComplete || before.isFinalStage) {
    if (before.stageComplete && before.isFinalStage) {
      showToast("도시의 골격이 완성되었습니다", "ok");
    }
    return;
  }
  const next = advanceGoalStage();
  if (!next) {
    return;
  }
  setStatus(`다음 풍경 · ${next.label}`, "ok");
  showToast(`다음 단계 · ${next.label}`, "ok");
  refreshHud();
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
  ctx.strokeStyle = COLOR_GRID;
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

function fillPatternOrColor(img, fallback) {
  if (img) {
    const pattern = ctx.createPattern(img, "repeat");
    if (pattern) {
      return pattern;
    }
  }
  return fallback;
}

function shade(hex, factor) {
  const n = hex.replace("#", "");
  const r = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

function fillPoly(points, color) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i][0], points[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawGroundShadow(radiusX, radiusY) {
  ctx.fillStyle = "rgba(72, 58, 40, 0.2)";
  ctx.beginPath();
  ctx.ellipse(0, radiusY * 0.65, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawWalls(halfW, halfD, wall, color) {
  fillPoly(
    [
      [-halfW, -wall],
      [0, halfD - wall],
      [0, halfD],
      [-halfW, 0],
    ],
    shade(color, 0.72)
  );
  fillPoly(
    [
      [halfW, -wall],
      [0, halfD - wall],
      [0, halfD],
      [halfW, 0],
    ],
    shade(color, 0.9)
  );
}

function drawHouse(b, pulse) {
  const scale = camera.zoom * pulse;
  const halfW = b.w * 0.5 * scale;
  const halfD = b.h * 0.4 * scale;
  const wall = Math.min(b.w, b.h) * 0.46 * scale;
  const roof = wall * 1.25;
  const overhang = 1.32;
  drawGroundShadow(halfW * 1.45, halfD * 0.42);
  drawWalls(halfW, halfD, wall, b.color);

  const eL = [-halfW * overhang, -wall];
  const eR = [halfW * overhang, -wall];
  const eF = [0, halfD * overhang - wall];
  const eB = [0, -halfD * overhang - wall];
  const peak = [0, -wall - roof];
  const roofDark = shade(b.color, 0.52);
  const roofLight = shade(b.color, 0.68);
  fillPoly([eB, eL, peak], roofDark);
  fillPoly([eB, peak, eR], roofLight);
  fillPoly([eF, peak, eL], roofDark);
  fillPoly([eF, eR, peak], roofLight);

  const chimneyW = Math.max(2.2, halfW * 0.16);
  const chimneyH = roof * 0.42;
  ctx.fillStyle = "#a68462";
  ctx.fillRect(halfW * 0.22, peak[1] + roof * 0.18, chimneyW, chimneyH);
}

function drawShop(b, pulse) {
  const scale = camera.zoom * pulse;
  const halfW = b.w * 0.58 * scale;
  const halfD = b.h * 0.46 * scale;
  const wall = Math.min(b.w, b.h) * 0.34 * scale;
  const rise = wall * 1.15;
  const overhang = 1.24;
  drawGroundShadow(halfW * 1.5, halfD * 0.4);
  drawWalls(halfW, halfD, wall, b.color);

  const eF = [0, halfD * overhang - wall + rise * 0.08];
  const eR = [halfW * overhang, -wall - rise * 0.35];
  const eB = [0, -halfD * overhang - wall - rise];
  const eL = [-halfW * overhang, -wall - rise * 0.35];
  fillPoly([eL, eB, eF], shade(b.color, 0.58));
  fillPoly([eR, eF, eB], shade(b.color, 0.76));
}

function drawPine(spread) {
  drawGroundShadow(spread * 0.78, spread * 0.24);
  const trunkW = Math.max(1.6, spread * 0.14);
  ctx.fillStyle = "#6b442c";
  ctx.fillRect(-trunkW / 2, -spread * 0.08, trunkW, spread * 0.62);

  const tiers = [
    { top: -spread * 0.42, halfW: spread * 0.92, base: spread * 0.16, dark: "#245c30", light: "#3d8a46" },
    { top: -spread * 0.86, halfW: spread * 0.66, base: -spread * 0.22, dark: "#2f7340", light: "#58a85e" },
    { top: -spread * 1.24, halfW: spread * 0.38, base: -spread * 0.58, dark: "#3c8c4c", light: "#7ec87a" },
  ];
  for (const tier of tiers) {
    fillPoly(
      [
        [0, tier.top],
        [-tier.halfW, tier.base],
        [0, tier.base + spread * 0.05],
      ],
      tier.dark
    );
    fillPoly(
      [
        [0, tier.top],
        [tier.halfW, tier.base],
        [0, tier.base + spread * 0.05],
      ],
      tier.light
    );
  }
}

function drawRoad(start, end, color = COLOR_ROAD, width = 10) {
  const s = worldToScreen(start, camera);
  const e = worldToScreen(end, camera);
  const isPreview = color === COLOR_ROAD_PREVIEW;
  ctx.strokeStyle = isPreview ? color : fillPatternOrColor(textures.road, color);
  ctx.lineWidth = width * (isPreview ? 1 : Math.max(1, camera.zoom * 0.55));
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(e.x, e.y);
  ctx.stroke();
}

function drawIsoBuilding(b, pulse) {
  if (b.type === "tower") {
    drawPine(Math.max(b.w, b.h) * 0.62 * camera.zoom * pulse);
    return;
  }
  if (b.type === "shop") {
    drawShop(b, pulse);
    return;
  }
  drawHouse(b, pulse);
}

function drawTreeNear(center, seed) {
  const scale = camera.zoom;
  const side = seed % 2 === 0 ? -1 : 1;
  const ox = side * 18 * scale;
  const oy = ((seed % 3) - 1) * 5 * scale;
  ctx.save();
  ctx.translate(center.x + ox, center.y + oy);
  drawPine(6.2 * scale);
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
    ctx.restore();
  }
}

function drawIntersections() {
  for (const ix of state.intersections) {
    const p = worldToScreen(ix.point, camera);
    ctx.fillStyle = COLOR_INTERSECTION;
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
    drawRoad(input.dragStartWorld, input.dragCurrentWorld, COLOR_ROAD_PREVIEW, 6);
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
    setStatus("되돌릴 길이 없습니다.", "err");
    showToast("되돌릴 내용이 없습니다", "err");
  } else {
    setStatus("한 걸음 되돌렸습니다.", "ok");
    showToast("되돌렸습니다", "info");
  }
  refreshHud();
}

canvas.addEventListener("contextmenu", (event) => event.preventDefault());

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 2) {
    input.panning = true;
    input.panStartScreen = getScreenPoint(event);
    input.panStartOffset = { x: camera.offsetX, y: camera.offsetY };
    setModeUI("pan");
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
  setModeUI("draw");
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
    setModeUI("idle");
    return;
  }

  if (!input.drawingRoad || !input.dragStartWorld || !input.dragCurrentWorld) {
    return;
  }

  pushHistory();
  const result = addRoad(input.dragStartWorld, input.dragCurrentWorld);
  if (!result.ok) {
    dropLastHistory();
    const msg = `도로 생성 실패 · 너무 짧습니다 (최소 ${ROAD_RULES.minLength})`;
    setStatus(msg, "err");
    showToast("너무 짧아 도로가 놓이지 않았습니다", "err");
  } else if (result.buildingsAdded > 0) {
    const msg = `도로 생성 · 건물 ${result.buildingsAdded}채`;
    setStatus(msg, "ok");
    showToast(msg, "ok");
  } else {
    const msg = "도로 생성 · 건물이 설 자리가 없습니다";
    setStatus(msg, "info");
    showToast("도로 생성 · 건물 자리 부족", "info");
  }

  input.drawingRoad = false;
  input.dragStartWorld = null;
  input.dragCurrentWorld = null;
  setModeUI("idle");
  refreshHud();
  maybeAdvanceStage();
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
  const result = saveState({ name: saveNameEl.value });
  if (!result.ok && result.reason === "empty_overwrite") {
    setStatus("빈 월드는 기존 도시를 덮지 않습니다.", "err");
    setSaveStatus("저장 실패 · 빈 월드", true);
    showToast("빈 월드는 덮어쓰지 않습니다", "err");
    return;
  }
  setStatus(`보관했습니다 · ${result.entry.name}`, "ok");
  setSaveStatus(`저장 완료 · ${result.entry.name}`);
  showToast(`보관함 · ${result.entry.name}`, "ok");
  saveNameEl.value = "";
  renderSaveList(result.entry.id);
});

clearBtn.addEventListener("click", () => {
  pushHistory();
  resetState();
  setStatus("도시를 비웠습니다. 되돌리기로 복구할 수 있습니다.", "info");
  setSaveStatus("");
  showToast("도시를 비웠습니다", "info");
  refreshHud();
});

undoBtn.addEventListener("click", () => {
  performUndo();
});

hudToggleBtn.addEventListener("click", () => {
  const collapsed = hudEl.classList.toggle("is-collapsed");
  hudToggleBtn.textContent = collapsed ? "펼치기" : "접기";
  hudToggleBtn.setAttribute("aria-expanded", String(!collapsed));
});

setModeUI("idle");
setStatus("빈 캔버스입니다. 드래그로 도로를 그려 보세요.", "info");
refreshHud();
loadTextures().then(() => {
  draw();
});
