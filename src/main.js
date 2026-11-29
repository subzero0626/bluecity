import { commitRoadDrag, ROAD_RULES } from "./city.js";
import { screenToWorld, worldToScreen } from "./geometry.js";
import { layoutTrees } from "./placement.js";
import {
  createRoadDrag,
  finalizeDragPoints,
  previewJunctions,
  roadLineWidth,
  updateRoadDrag,
} from "./road-drag.js";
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
  drag: null,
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
    modeChipEl.textContent = "도로 드래그 중";
    modeChipEl.className = "chip chip--mode is-draw";
    modeHintEl.textContent = "드래그를 놓으면 도로가 확정됩니다. (스냅 15° · 최소길이 12)";
  } else if (mode === "pan") {
    modeChipEl.textContent = "카메라 이동";
    modeChipEl.className = "chip chip--mode is-pan";
    modeHintEl.textContent = "우클릭 드래그로 카메라를 이동합니다.";
  } else {
    modeChipEl.textContent = "도로 그리기";
    modeChipEl.className = "chip chip--mode";
    modeHintEl.textContent = "좌클릭 드래그: 도로 생성 · 우클릭 드래그: 카메라 · 휠: 줌";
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
    empty.textContent = "저장된 도시 없음";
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
        setStatus("저장된 데이터가 없습니다.", "err");
        setSaveStatus("불러오기 실패", true);
        showToast("저장된 데이터 없음", "err");
        return;
      }
      setStatus(`불러오기 완료 · ${result.name}`, "ok");
      setSaveStatus(`불러옴 · ${result.name}`);
      showToast(`불러옴: ${result.name}`, "ok");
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
  metricSegments.textContent = `세그먼트 ${progress.segments} · 도로 수치는 드래그 ${progress.roads}회 기준`;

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
    metricGoal.textContent = "최종 목표 달성! 대도시 골격 완성";
    metricGoal.className = "goal-line is-complete";
  } else if (progress.stageComplete && progress.nextStage) {
    metricGoal.textContent = `단계 완료 · 다음: ${progress.nextStage.label}`;
    metricGoal.className = "goal-line is-complete";
  } else {
    metricGoal.textContent = `목표 진행 ${doneCount}/3 · 스냅 ${ROAD_RULES.snapDeg}° / 최소길이 ${ROAD_RULES.minLength}`;
    metricGoal.className = "goal-line";
  }

  undoBtn.disabled = !canUndo();
  renderSaveList();
}

function maybeAdvanceStage() {
  const before = getProgress();
  if (!before.stageComplete || before.isFinalStage) {
    if (before.stageComplete && before.isFinalStage) {
      showToast("최종 목표 달성!", "ok");
    }
    return;
  }
  const next = advanceGoalStage();
  if (!next) {
    return;
  }
  setStatus(`다음 목표 해금 · ${next.label}`, "ok");
  showToast(`다음 목표: ${next.label}`, "ok");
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

function drawRoadPath(points, color, preview) {
  if (points.length < 2) {
    return;
  }
  ctx.strokeStyle = preview ? color : fillPatternOrColor(textures.road, color);
  ctx.lineWidth = roadLineWidth(camera.zoom);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  const first = worldToScreen(points[0], camera);
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i += 1) {
    const point = worldToScreen(points[i], camera);
    ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();
}

function drawRoad(start, end, color = COLOR_ROAD) {
  drawRoadPath([start, end], color, color === COLOR_ROAD_PREVIEW);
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

function drawTreeAt(center) {
  const scale = camera.zoom;
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.fillStyle = shade("#8b5a2b", 0.95);
  ctx.fillRect(-1.2 * scale, 0, 2.4 * scale, 5 * scale);
  ctx.fillStyle = fillPatternOrColor(textures.park, "#68c56a");
  ctx.beginPath();
  ctx.arc(0, -2 * scale, 5.5 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrees() {
  const trees = layoutTrees(state.buildings, state.roads, 1);
  for (const tree of trees) {
    drawTreeAt(worldToScreen(tree.center, camera));
  }
}

function drawBuildings() {
  const now = Date.now();
  for (const b of state.buildings) {
    const center = worldToScreen(b.center, camera);
    const age = b.spawnedAt == null ? BUILDING_FLASH_MS : now - b.spawnedAt;
    const flashing = age < BUILDING_FLASH_MS;
    const pulse = flashing ? 1 + Math.sin((age / BUILDING_FLASH_MS) * Math.PI * 4) * 0.18 : 1;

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
      ctx.lineTo(0, halfD - height);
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
  drawTrees();

  for (const road of state.roads) {
    drawRoad(road.start, road.end);
  }

  if (input.drawingRoad && input.drag) {
    const previewPoints = finalizeDragPoints(input.drag);
    drawRoadPath(previewPoints, COLOR_ROAD_PREVIEW, true);
    const joints = previewJunctions(input.drag, state.roads);
    for (const joint of joints) {
      const point = worldToScreen(joint, camera);
      ctx.fillStyle = COLOR_ROAD_PREVIEW;
      ctx.beginPath();
      ctx.arc(point.x, point.y, roadLineWidth(camera.zoom) * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOR_INTERSECTION;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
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
    setStatus("되돌릴 작업이 없습니다.", "err");
    showToast("되돌릴 작업이 없습니다", "err");
  } else {
    setStatus("마지막 작업을 되돌렸습니다.", "ok");
    showToast("Undo 완료", "info");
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
  input.drag = createRoadDrag(world);
  setModeUI("draw");
});

canvas.addEventListener("mousemove", (event) => {
  const screen = getScreenPoint(event);

  if (input.panning && input.panStartScreen && input.panStartOffset) {
    camera.offsetX = input.panStartOffset.x + (screen.x - input.panStartScreen.x);
    camera.offsetY = input.panStartOffset.y + (screen.y - input.panStartScreen.y);
    return;
  }

  if (!input.drawingRoad || !input.drag) {
    return;
  }

  const world = screenToWorld(screen, camera);
  input.drag = updateRoadDrag(input.drag, world, ROAD_RULES.snapDeg);
});

window.addEventListener("mouseup", (event) => {
  if (event.button === 2) {
    input.panning = false;
    setModeUI("idle");
    return;
  }

  if (!input.drawingRoad || !input.drag) {
    return;
  }

  pushHistory();
  const result = commitRoadDrag(input.drag);
  if (!result.ok) {
    dropLastHistory();
    const msg = `도로 길이가 너무 짧습니다. (최소 ${ROAD_RULES.minLength}, 스냅 ${ROAD_RULES.snapDeg}°)`;
    setStatus(msg, "err");
    showToast("도로 생성 실패 · 너무 짧음", "err");
  } else if (result.buildingsAdded > 0) {
    const msg = `도로 생성 · 건물 ${result.buildingsAdded}개 자동 배치`;
    setStatus(msg, "ok");
    showToast(msg, "ok");
  } else {
    const msg = "도로 생성 · 건물 배치 공간 부족 (다른 각도/길이 시도)";
    setStatus(msg, "info");
    showToast("도로 생성 · 건물 공간 부족", "info");
  }

  input.drawingRoad = false;
  input.drag = null;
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
    setStatus("빈 월드는 기존 세이브를 덮어쓰지 않습니다.", "err");
    setSaveStatus("저장 실패 · 빈 월드 덮어쓰기 차단", true);
    showToast("저장 실패: 빈 월드는 덮어쓰지 않습니다", "err");
    return;
  }
  setStatus(`로컬 저장 완료 · ${result.entry.name}`, "ok");
  setSaveStatus(`저장 완료 · ${result.entry.name}`);
  showToast(`저장됨: ${result.entry.name}`, "ok");
  saveNameEl.value = "";
  renderSaveList(result.entry.id);
});

clearBtn.addEventListener("click", () => {
  pushHistory();
  resetState();
  setStatus("초기화 완료 (Undo로 복구 가능)", "info");
  setSaveStatus("");
  showToast("월드 초기화", "info");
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
setStatus(`준비 완료 · 스냅 ${ROAD_RULES.snapDeg}° / 최소길이 ${ROAD_RULES.minLength}`, "info");
refreshHud();
loadTextures().then(() => {
  draw();
});
