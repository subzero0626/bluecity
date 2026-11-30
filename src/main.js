import { bridgeFootprints, bridgeLocal, paintBridge } from "./bridge-visual.js";
import { commitRoadDrag, eraseRoad, previewRoadPoints, ROAD_RULES, roadAt } from "./city.js";
import { acceptOffer, dismissOffer, offerChoices } from "./collect.js";
import {
  beginPlacement,
  cancelPlacement,
  commitPlacement,
  decorationAt,
  deleteDecoration,
  getDecorationSpec,
  getPlacement,
  moveDecoration,
  placementBlockReason,
} from "./decorations.js";
import { screenToWorld, worldToScreen } from "./geometry.js";
import { createLife, driveSpan, stepLife } from "./life.js";
import { centerDashes, crosswalksFor, insetFor, MARKINGS } from "./markings.js";
import { boxesOverlap, layoutTrees, treeBox } from "./placement.js";
import { createRoadDrag, roadLineWidth, updateRoadDrag } from "./road-drag.js";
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
const stageLabelEl = document.getElementById("stageLabel");
const barRoads = document.getElementById("barRoads");
const barBuildings = document.getElementById("barBuildings");
const barIntersections = document.getElementById("barIntersections");
const modeChipEl = document.getElementById("modeChip");
const modeHintEl = document.getElementById("modeHint");
const panelHintEl = document.getElementById("panelHint");
const hudEl = document.querySelector(".hud.panel");
const hudToggleBtn = document.getElementById("hudToggleBtn");
const placeTreeBtn = document.getElementById("placeTreeBtn");
const placeParkBtn = document.getElementById("placeParkBtn");
const placeFountainBtn = document.getElementById("placeFountainBtn");
const cancelPlaceBtn = document.getElementById("cancelPlaceBtn");
const moveDecoBtn = document.getElementById("moveDecoBtn");
const deleteDecoBtn = document.getElementById("deleteDecoBtn");
const eraseRoadBtn = document.getElementById("eraseRoadBtn");
const metricDecorations = document.getElementById("metricDecorations");

const camera = {
  offsetX: canvas.width * 0.5,
  offsetY: 120,
  zoom: 1.8,
};

const input = {
  drawingRoad: false,
  pressing: false,
  panning: false,
  drag: null,
  panStartScreen: null,
  panStartOffset: null,
  hoverWorld: null,
};

const decorate = {
  tool: "road",
  movingId: null,
  previewCenter: null,
  pointerStart: null,
};

const life = createLife();
let lastFrame = 0;

const BLOCK_REASON = {
  road: "도로 위에는 놓을 수 없습니다",
  building: "건물과 겹칩니다",
  overlap: "다른 장식과 겹칩니다",
  needs_road: "도로를 가로질러 놓으세요",
  unknown_kind: "없는 장식입니다",
  invalid_point: "놓을 수 없는 위치입니다",
  no_draft: "배치할 장식을 먼저 고르세요",
  missing: "장식을 찾지 못했습니다",
};

const BUILDING_FLASH_MS = 1200;
const STYLE = getComputedStyle(document.documentElement);
const COLOR_ROAD = STYLE.getPropertyValue("--road").trim() || "#9aa8bd";
const COLOR_ROAD_PREVIEW = STYLE.getPropertyValue("--road-preview").trim() || "#2d6bff";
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
  let hint = "드래그로 길을 긋습니다. 휠로 더 가까이 보고, 우클릭으로 카메라를 옮깁니다.";
  if (mode === "draw") {
    modeChipEl.textContent = "도로 드래그 중";
    modeChipEl.className = "chip chip--mode is-draw";
    hint = "드래그를 놓으면 도로가 됩니다.";
  } else if (mode === "pan") {
    modeChipEl.textContent = "카메라 이동";
    modeChipEl.className = "chip chip--mode is-pan";
    hint = "끄는 쪽으로 카메라가 따라갑니다.";
  } else if (mode === "place") {
    const spec = getDecorationSpec(getPlacement()?.kind);
    modeChipEl.textContent = `${spec?.label ?? "장식"} 배치`;
    modeChipEl.className = "chip chip--mode is-draw";
    hint = `${spec?.label ?? "장식"}을 놓을 빈 곳을 클릭하세요. 드래그하면 도로를 그립니다.`;
  } else if (mode === "move") {
    modeChipEl.textContent = "장식 이동";
    modeChipEl.className = "chip chip--mode is-pan";
    hint = "장식을 끌어 빈 곳에 놓습니다. Esc로 취소합니다.";
  } else if (mode === "delete") {
    modeChipEl.textContent = "장식 삭제";
    modeChipEl.className = "chip chip--mode is-pan";
    hint = "지울 장식을 클릭합니다. Esc로 도로 그리기로 돌아갑니다.";
  } else if (mode === "erase") {
    modeChipEl.textContent = "도로 지우기";
    modeChipEl.className = "chip chip--mode is-pan";
    hint = "지울 길을 클릭하세요. 드래그하면 도로를 다시 그립니다.";
  } else {
    modeChipEl.textContent = "도로 그리기";
    modeChipEl.className = "chip chip--mode";
  }
  modeHintEl.textContent = hint;
  if (panelHintEl) {
    panelHintEl.textContent = hint;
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
      cancelPlacement();
      decorate.tool = "road";
      decorate.movingId = null;
      decorate.previewCenter = null;
      syncDecorateButtons();
      setModeUI("idle");
      canvas.style.cursor = "crosshair";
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

  if (progress.stageComplete && progress.isFinalStage) {
    metricGoal.textContent = "최종 목표 달성! 대도시 골격 완성";
    metricGoal.className = "goal-line is-complete";
  } else if (progress.stageComplete && progress.nextStage) {
    metricGoal.textContent = `단계 완료 · 다음: ${progress.nextStage.label}`;
    metricGoal.className = "goal-line is-complete";
  } else {
    metricGoal.textContent = `목표 진행 ${progress.goalDone}/${progress.goalTotal}`;
    metricGoal.className = "goal-line";
  }

  metricDecorations.textContent = `장식 ${state.decorations.length}`;
  undoBtn.disabled = !canUndo();
  renderSaveList();
  renderOwned();
  syncOffer();
}

function renderOwned() {
  const list = document.getElementById("ownedList");
  if (!list) {
    return;
  }
  list.innerHTML = "";
  if (state.ownedKinds.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "아직 없음";
    list.append(empty);
    return;
  }
  const placement = getPlacement();
  for (const kind of state.ownedKinds) {
    const spec = getDecorationSpec(kind);
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.dataset.kind = kind;
    button.textContent = spec?.label ?? kind;
    if (decorate.tool === "place" && placement?.kind === kind) {
      button.classList.add("is-active");
    }
    button.addEventListener("click", () => selectPlace(kind));
    item.append(button);
    list.append(item);
  }
}

function paintOfferIcon(canvas, spec) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2 + 6);
  if (spec.kind === "bridge") {
    const layout = bridgeLocal(spec, 1, 0);
    const fit = Math.min(36 / (layout.towerTop + layout.towerW), 38 / layout.halfSpan);
    ctx.scale(fit, fit);
    ctx.translate(0, layout.towerTop * 0.35);
    paintBridge(ctx, layout, spec);
  } else {
    const r = 12;
    ctx.fillStyle = spec.color || "#c4b8a5";
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function syncOffer() {
  const modal = document.getElementById("offerModal");
  const box = document.getElementById("offerChoices");
  if (!modal || !box) {
    return;
  }
  if (state.offeredAtStroke === state.roadStrokes) {
    modal.hidden = true;
    return;
  }
  const choices = offerChoices(state.roadStrokes, state.ownedKinds);
  if (choices.length === 0) {
    modal.hidden = true;
    return;
  }
  box.innerHTML = "";
  for (const spec of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--primary";
    const icon = document.createElement("canvas");
    icon.className = "offer-icon";
    icon.width = 84;
    icon.height = 48;
    paintOfferIcon(icon, spec);
    const label = document.createElement("span");
    label.textContent = spec.label;
    button.append(icon, label);
    button.addEventListener("click", () => {
      pushHistory();
      acceptOffer(spec.kind);
      setStatus(`${spec.label} 보유`, "ok");
      showToast(`${spec.label} 보유`, "ok");
      refreshHud();
    });
    box.append(button);
  }
  modal.hidden = false;
  placeOfferCard();
}

function latestStrokeTip() {
  const roads = state.roads.filter((road) => road.strokeId === state.roadStrokes);
  const marked = roads.find((road) => road.strokeTip);
  if (marked) {
    return marked.strokeTip;
  }
  const last = roads[roads.length - 1];
  return last ? last.end : null;
}

function placeOfferCard() {
  const modal = document.getElementById("offerModal");
  if (!modal || modal.hidden) {
    return;
  }
  const tip = latestStrokeTip();
  const screen = tip ? worldToScreen(tip, camera) : { x: canvas.width, y: canvas.height };
  const rect = canvas.getBoundingClientRect();
  const sx = rect.left + (screen.x / canvas.width) * rect.width;
  const sy = rect.top + (screen.y / canvas.height) * rect.height;
  const endOnRight = sx >= window.innerWidth / 2;
  const endOnBottom = sy >= window.innerHeight / 2;
  const margin = 16;
  const hudRect = hudEl && !hudEl.classList.contains("is-collapsed") ? hudEl.getBoundingClientRect() : null;
  const left = hudRect ? Math.round(hudRect.right + 12) : margin;
  modal.style.top = endOnBottom ? "72px" : "auto";
  modal.style.bottom = endOnBottom ? "auto" : `${margin}px`;
  modal.style.left = endOnRight ? `${left}px` : "auto";
  modal.style.right = endOnRight ? "auto" : `${margin}px`;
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

const BOARD_REACH = 600;

function outsideBoard(world) {
  return !world || Math.abs(world.x) > BOARD_REACH || Math.abs(world.y) > BOARD_REACH;
}

const GROUND = {
  top: "#7d9a62",
  alt: "#719158",
  edge: "#62824c",
  edgeDark: "#567444",
};

function drawGround() {
  ctx.fillStyle = GROUND.top;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const corners = [
    { x: 0, y: 0 },
    { x: canvas.width, y: 0 },
    { x: 0, y: canvas.height },
    { x: canvas.width, y: canvas.height },
  ].map((point) => screenToWorld(point, camera));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of corners) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const step = 42;
  const x0 = Math.floor((minX - step) / step) * step;
  const x1 = Math.ceil((maxX + step) / step) * step;
  const y0 = Math.floor((minY - step) / step) * step;
  const y1 = Math.ceil((maxY + step) / step) * step;
  const drop = Math.max(3, camera.zoom * 2);
  for (let x = x0; x < x1; x += step) {
    for (let y = y0; y < y1; y += step) {
      const pts = [
        worldToScreen({ x, y }, camera),
        worldToScreen({ x: x + step, y }, camera),
        worldToScreen({ x: x + step, y: y + step }, camera),
        worldToScreen({ x, y: y + step }, camera),
      ];
      let bottom = 0;
      for (let i = 1; i < pts.length; i += 1) {
        if (pts[i].y > pts[bottom].y) {
          bottom = i;
        }
      }
      const left = pts[(bottom + 3) % 4];
      const mid = pts[bottom];
      const right = pts[(bottom + 1) % 4];
      ctx.fillStyle = GROUND.edge;
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(mid.x, mid.y);
      ctx.lineTo(mid.x, mid.y + drop);
      ctx.lineTo(left.x, left.y + drop);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = GROUND.edgeDark;
      ctx.beginPath();
      ctx.moveTo(mid.x, mid.y);
      ctx.lineTo(right.x, right.y);
      ctx.lineTo(right.x, right.y + drop);
      ctx.lineTo(mid.x, mid.y + drop);
      ctx.closePath();
      ctx.fill();
      const alt = (Math.round(x / step) + Math.round(y / step)) % 2 === 0;
      ctx.fillStyle = alt ? GROUND.top : GROUND.alt;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

function shade(hex, factor) {
  const n = hex.replace("#", "");
  const r = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(n.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

function drawnRoadWidth() {
  return Math.max(14, roadLineWidth(camera.zoom));
}

function drawRoadPath(points, color, preview) {
  if (points.length < 2) {
    return;
  }
  ctx.strokeStyle = preview ? color : "#5c6770";
  ctx.lineWidth = drawnRoadWidth();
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

function sameRoadPoint(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y) < 0.8;
}

function roadChains(roads) {
  const items = roads.map((road) => ({ road, used: false }));
  const chains = [];
  for (const item of items) {
    if (item.used) {
      continue;
    }
    item.used = true;
    const chain = [{ ...item.road.start }, { ...item.road.end }];
    let grew = true;
    while (grew) {
      grew = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];
      for (const other of items) {
        if (
          other.used ||
          other.road.strokeId == null ||
          other.road.strokeId !== item.road.strokeId
        ) {
          continue;
        }
        if (sameRoadPoint(other.road.start, tail)) {
          chain.push({ ...other.road.end });
          other.used = true;
          grew = true;
        } else if (sameRoadPoint(other.road.end, tail)) {
          chain.push({ ...other.road.start });
          other.used = true;
          grew = true;
        } else if (sameRoadPoint(other.road.end, head)) {
          chain.unshift({ ...other.road.start });
          other.used = true;
          grew = true;
        } else if (sameRoadPoint(other.road.start, head)) {
          chain.unshift({ ...other.road.end });
          other.used = true;
          grew = true;
        }
      }
    }
    chains.push(chain);
  }
  return chains;
}

function drawMarkingSegment(start, end) {
  const a = worldToScreen(start, camera);
  const b = worldToScreen(end, camera);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function drawCenterLine(start, end, intersections) {
  const dashes = centerDashes(start, end, {
    startInset: insetFor(start, intersections),
    endInset: insetFor(end, intersections),
  });
  ctx.save();
  ctx.strokeStyle = MARKINGS.lane;
  ctx.lineWidth = Math.max(2, drawnRoadWidth() * 0.16);
  ctx.lineCap = "butt";
  for (const dash of dashes) {
    drawMarkingSegment(dash.start, dash.end);
  }
  ctx.restore();
}

function drawCrosswalkStripe(center, origin, tip) {
  const a = worldToScreen(origin, camera);
  const b = worldToScreen(tip, camera);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const across = drawnRoadWidth() * 0.92;
  const screen = worldToScreen(center, camera);
  const px = -dy / len;
  const py = dx / len;
  ctx.beginPath();
  ctx.moveTo(screen.x - px * across, screen.y - py * across);
  ctx.lineTo(screen.x + px * across, screen.y + py * across);
  ctx.stroke();
}

function drawRoadMarkings() {
  for (const road of state.roads) {
    drawCenterLine(road.start, road.end, state.intersections);
  }
  ctx.save();
  ctx.strokeStyle = MARKINGS.zebra;
  ctx.lineWidth = Math.max(2.2, drawnRoadWidth() * 0.16);
  ctx.lineCap = "butt";
  for (const pack of crosswalksFor(state.intersections, state.roads)) {
    for (const center of pack.centers) {
      drawCrosswalkStripe(center, pack.point, pack.tip);
    }
  }
  ctx.restore();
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

function drawGroundShadow(radiusX, radiusY, offsetY = 0) {
  ctx.fillStyle = "rgba(8, 12, 22, 0.48)";
  ctx.beginPath();
  ctx.ellipse(0, offsetY, radiusX, Math.max(2.4, radiusY), 0, 0, Math.PI * 2);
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
  drawGroundShadow(halfW * 1.05, Math.max(2.6, halfD * 0.28), halfD * 0.72);
  drawWalls(halfW, halfD, wall, b.color);

  const eL = [-halfW * overhang, -wall];
  const eR = [halfW * overhang, -wall];
  const eF = [0, halfD * overhang - wall];
  const eB = [0, -halfD * overhang - wall];
  const peak = [0, -wall - roof];
  fillPoly([eB, eL, peak], shade(b.color, 0.52));
  fillPoly([eB, peak, eR], shade(b.color, 0.68));
  fillPoly([eF, peak, eL], shade(b.color, 0.52));
  fillPoly([eF, eR, peak], shade(b.color, 0.68));

  ctx.fillStyle = "#a68462";
  ctx.fillRect(halfW * 0.22, peak[1] + roof * 0.18, Math.max(2.2, halfW * 0.16), roof * 0.42);
}

function drawShop(b, pulse) {
  const scale = camera.zoom * pulse;
  const halfW = b.w * 0.58 * scale;
  const halfD = b.h * 0.46 * scale;
  const wall = Math.min(b.w, b.h) * 0.34 * scale;
  const rise = wall * 1.15;
  const overhang = 1.24;
  drawGroundShadow(halfW * 1.05, Math.max(2.6, halfD * 0.28), halfD * 0.55);
  drawWalls(halfW, halfD, wall, b.color);

  const eF = [0, halfD * overhang - wall + rise * 0.08];
  const eR = [halfW * overhang, -wall - rise * 0.35];
  const eB = [0, -halfD * overhang - wall - rise];
  const eL = [-halfW * overhang, -wall - rise * 0.35];
  fillPoly([eL, eB, eF], shade(b.color, 0.58));
  fillPoly([eR, eF, eB], shade(b.color, 0.76));
}

function drawPine(spread) {
  drawGroundShadow(spread * 0.42, Math.max(2.4, spread * 0.1), spread * 0.5);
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

function drawIsoBuilding(b, pulse) {
  if (b.type === "tower") {
    drawPine(Math.max(b.w, b.h) * 0.72 * camera.zoom * pulse);
    return;
  }
  if (b.type === "shop") {
    drawShop(b, pulse);
    return;
  }
  drawHouse(b, pulse);
}

function drawTreeAt(center) {
  ctx.save();
  ctx.translate(center.x, center.y);
  drawPine(Math.max(8, 7 * camera.zoom));
  ctx.restore();
}

function treeBlockedByBridge(center) {
  const box = treeBox(center, camera.zoom);
  return state.decorations.some((deco) => {
    if (deco.kind !== "bridge") {
      return false;
    }
    const spec = getDecorationSpec(deco.kind);
    if (!spec) {
      return false;
    }
    return bridgeFootprints(deco.center, spec, state.roads, camera.zoom).some((foot) =>
      boxesOverlap(box, foot, 2)
    );
  });
}

function drawTrees() {
  const trees = layoutTrees(state.buildings, state.roads, camera.zoom);
  for (const tree of trees) {
    if (treeBlockedByBridge(tree.center)) {
      continue;
    }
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
    ctx.restore();
  }
}

function drawParkGround(r, spec) {
  ctx.fillStyle = "#2f6e3a";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.16, r * 0.95, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = spec.color;
  ctx.beginPath();
  ctx.ellipse(-r * 0.06, r * 0.08, r * 0.62, r * 0.2, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#b7e2a8";
  ctx.lineWidth = Math.max(1.6, r * 0.055);
  ctx.lineCap = "round";
  for (const t of [-0.55, -0.28, 0.02, 0.28, 0.52]) {
    ctx.beginPath();
    ctx.moveTo(t * r, r * 0.2);
    ctx.quadraticCurveTo(t * r + r * 0.08, r * 0.02, t * r + r * 0.02, -r * 0.16);
    ctx.stroke();
  }
}

function drawParkTrees(r) {
  ctx.save();
  ctx.translate(-r * 0.28, -r * 0.04);
  drawPine(r * 0.72);
  ctx.restore();
  ctx.save();
  ctx.translate(r * 0.3, r * 0.08);
  drawPine(r * 0.5);
  ctx.restore();
}

function drawParkCanopy() {
  const spec = getDecorationSpec("park");
  const radius = spec?.radius || 16;
  for (const deco of state.decorations) {
    if (deco.kind !== "park" || deco.id === decorate.movingId) {
      continue;
    }
    const center = worldToScreen(deco.center, camera);
    ctx.save();
    ctx.translate(center.x, center.y);
    drawParkTrees(radius * camera.zoom);
    ctx.restore();
  }
}

function drawOneDecoration(deco, alpha, invalid) {
  const spec = getDecorationSpec(deco.kind) || {
    radius: deco.radius || 8,
    color: deco.color || "#67b85a",
    trunk: "#8a5a32",
    accent: "#3e8f45",
    stone: "#d7d0c4",
    jet: "#e7fbff",
  };
  const center = worldToScreen(deco.center, camera);
  const scaled = spec.radius * (spec.drawScale || 1) * camera.zoom;
  const r = deco.kind === "waterfall" ? Math.max(46, scaled) : scaled;
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.globalAlpha = alpha;

  if (deco.kind === "park") {
    drawParkGround(r, spec);
    if (alpha < 1) {
      drawParkTrees(r);
    }
  } else if (deco.kind === "plaza" || deco.kind === "lake") {
    ctx.fillStyle = spec.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.accent;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.45, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (deco.kind === "bench") {
    ctx.fillStyle = spec.wood;
    ctx.fillRect(-r * 0.7, r * 0.05, r * 1.4, r * 0.18);
    ctx.fillStyle = spec.color;
    ctx.fillRect(-r * 0.55, -r * 0.35, r * 1.1, r * 0.16);
  } else if (deco.kind === "statue") {
    ctx.fillStyle = spec.accent || "#8d8a84";
    ctx.fillRect(-r * 0.7, r * 0.22, r * 1.4, r * 0.28);
    ctx.fillStyle = shade(spec.color, 0.78);
    ctx.fillRect(-r * 0.22, -r * 0.42, r * 0.44, r * 0.7);
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(-r * 0.46, -r * 0.12);
    ctx.lineTo(r * 0.46, -r * 0.12);
    ctx.stroke();
    ctx.fillStyle = spec.color;
    ctx.beginPath();
    ctx.arc(0, -r * 0.62, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  } else if (deco.kind === "waterfall") {
    ctx.fillStyle = spec.rock || "#8d7562";
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.05);
    ctx.lineTo(-r * 0.38, -r * 0.9);
    ctx.lineTo(r * 0.38, -r * 0.9);
    ctx.lineTo(r * 0.72, -r * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = spec.color;
    ctx.fillRect(-r * 0.34, -r * 0.78, r * 0.68, r * 0.86);
    ctx.fillStyle = spec.foam || "#e7fbff";
    ctx.fillRect(-r * 0.3, -r * 0.84, r * 0.6, r * 0.1);
    ctx.fillRect(-r * 0.22, -r * 0.42, r * 0.1, r * 0.46);
    ctx.fillStyle = spec.pool || "#2f8f9e";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.16, r * 0.7, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (deco.kind === "bridge") {
    const layout = bridgeLocal(spec, camera.zoom, 0);
    paintBridge(ctx, layout, spec);
  } else if (deco.kind === "tunnel") {
    ctx.fillStyle = spec.color;
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.35);
    ctx.lineTo(-r * 0.75, -r * 0.1);
    ctx.quadraticCurveTo(0, -r * 0.95, r * 0.75, -r * 0.1);
    ctx.lineTo(r * 0.75, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = spec.rim || "#d9d3c7";
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, r * 0.28);
    ctx.lineTo(-r * 0.48, 0);
    ctx.quadraticCurveTo(0, -r * 0.7, r * 0.48, 0);
    ctx.lineTo(r * 0.48, r * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = spec.mouth || "#2c3338";
    ctx.beginPath();
    ctx.moveTo(-r * 0.32, r * 0.22);
    ctx.lineTo(-r * 0.32, r * 0.02);
    ctx.quadraticCurveTo(0, -r * 0.48, r * 0.32, r * 0.02);
    ctx.lineTo(r * 0.32, r * 0.22);
    ctx.closePath();
    ctx.fill();
  } else if (deco.kind === "overpass") {
    ctx.fillStyle = spec.pillar || "#6e6256";
    ctx.fillRect(-r * 0.55, -r * 0.02, r * 0.14, r * 0.5);
    ctx.fillRect(r * 0.41, -r * 0.02, r * 0.14, r * 0.5);
    ctx.fillStyle = spec.color;
    ctx.fillRect(-r * 0.8, -r * 0.28, r * 1.6, r * 0.18);
    ctx.fillStyle = spec.edge || "#d9d3c7";
    ctx.fillRect(-r * 0.8, -r * 0.34, r * 1.6, r * 0.07);
  } else if (deco.kind === "lookout") {
    ctx.fillStyle = spec.color;
    ctx.fillRect(-r * 0.18, -r * 0.1, r * 0.36, r * 0.95);
    ctx.fillStyle = spec.deck || "#e07a5f";
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.28, r * 0.62, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.cap || "#8d8a84";
    ctx.beginPath();
    ctx.arc(0, -r * 0.52, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (deco.kind === "fair") {
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = Math.max(1.5, r * 0.08);
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.58);
    ctx.lineTo(0, r * 0.34);
    ctx.moveTo(-r * 0.46, -r * 0.12);
    ctx.lineTo(r * 0.46, -r * 0.12);
    ctx.stroke();
    ctx.fillStyle = spec.cabin || "#ffd166";
    ctx.beginPath();
    ctx.arc(0, -r * 0.58, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.base || "#6e6256";
    ctx.fillRect(-r * 0.42, r * 0.22, r * 0.84, r * 0.12);
  } else if (deco.kind === "hall") {
    ctx.fillStyle = spec.base || "#8d7562";
    ctx.fillRect(-r * 0.86, r * 0.02, r * 1.72, r * 0.16);
    ctx.fillStyle = spec.color;
    ctx.fillRect(-r * 0.72, -r * 0.28, r * 1.44, r * 0.32);
    ctx.fillStyle = spec.roof || "#c4564a";
    ctx.beginPath();
    ctx.moveTo(-r * 0.26, -r * 0.28);
    ctx.lineTo(0, -r * 0.78);
    ctx.lineTo(r * 0.26, -r * 0.28);
    ctx.closePath();
    ctx.fill();
  } else if (deco.kind === "fountain") {
    ctx.fillStyle = spec.stone;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.58, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.jet;
    ctx.fillRect(-r * 0.06, -r * 0.72, r * 0.12, r * 0.62);
  } else {
    drawPine(r);
  }

  if (invalid) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#c44747";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.52, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlacedDecorations(...kinds) {
  for (const deco of state.decorations) {
    if (!kinds.includes(deco.kind) || deco.id === decorate.movingId) {
      continue;
    }
    drawOneDecoration(deco, 1, false);
  }
}

function drawDecorationGhost() {
  if (decorate.tool === "move" && decorate.movingId && decorate.previewCenter) {
    const original = state.decorations.find((item) => item.id === decorate.movingId);
    if (original) {
      const blocked = placementBlockReason(original.kind, decorate.previewCenter, original.id);
      drawOneDecoration({ ...original, center: decorate.previewCenter }, 0.85, Boolean(blocked));
    }
  }

  if (decorate.tool === "place" && input.hoverWorld && getPlacement()) {
    const kind = getPlacement().kind;
    const spec = getDecorationSpec(kind);
    const blocked = placementBlockReason(kind, input.hoverWorld);
    drawOneDecoration(
      {
        kind,
        center: input.hoverWorld,
        radius: spec.radius,
        color: spec.color,
      },
      0.55,
      Boolean(blocked)
    );
  }
}

function carAlong(road, car) {
  const span = driveSpan(road, state.roads);
  if (!span) {
    return null;
  }
  const halfWorld = Math.max(52, 34 * camera.zoom) / 2 / Math.max(camera.zoom, 0.5) + 20;
  let from = span.from;
  let to = span.to;
  if (from > 0) {
    from = Math.max(from, halfWorld);
  }
  if (to < span.len) {
    to = Math.min(to, span.len - halfWorld);
  }
  if (to - from < 8) {
    return null;
  }
  return {
    along: Math.max(from, Math.min(to, car.distance)),
    len: span.len,
  };
}

function drawVehicle(color) {
  const length = Math.max(52, 34 * camera.zoom);
  const width = Math.max(24, 15 * camera.zoom);
  const wheelR = Math.max(4.2, width * 0.16);
  const axle = length * 0.32;
  const track = width * 0.46;

  ctx.fillStyle = "#2a241c";
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(sx * axle, sy * track, wheelR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-length / 2, -width * 0.32, length, width * 0.64, 5);
  ctx.fill();
  ctx.strokeStyle = "#243044";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = shade(color, 0.55);
  ctx.beginPath();
  ctx.roundRect(-length * 0.12, -width * 0.2, length * 0.4, width * 0.4, 3);
  ctx.fill();

  ctx.fillStyle = "rgba(232, 244, 255, 0.75)";
  ctx.fillRect(length * 0.2, -width * 0.14, length * 0.07, width * 0.28);
}

function drawWalker(color, swing) {
  ctx.fillStyle = "rgba(8, 12, 22, 0.45)";
  ctx.beginPath();
  ctx.ellipse(0, 8, 7, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = shade(color, 0.55);
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-2, -1);
  ctx.lineTo(-2 + swing, 8);
  ctx.moveTo(2, -1);
  ctx.lineTo(2 - swing, 8);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-4, -8);
  ctx.lineTo(-7, -2 + swing * 0.35);
  ctx.moveTo(4, -8);
  ctx.lineTo(7, -2 - swing * 0.35);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, -8, 4.2, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f4d2b3";
  ctx.beginPath();
  ctx.arc(0, -16, 4.4, 0, Math.PI * 2);
  ctx.fill();
}

const WALKER_BODY = [
  [0, -16],
  [-8, -14],
  [8, -14],
  [-7, -4],
  [7, -4],
  [-6, 8],
  [6, 8],
];

function screenRoadHit(point, road) {
  const a = worldToScreen(road.start, camera);
  const b = worldToScreen(road.end, camera);
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby || 1;
  const len = Math.sqrt(len2);
  let t = ((point.x - a.x) * abx + (point.y - a.y) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const closest = { x: a.x + abx * t, y: a.y + aby * t };
  return {
    dist: Math.hypot(point.x - closest.x, point.y - closest.y),
    closest,
    tangent: { x: abx / len, y: aby / len },
  };
}

function walkerOnRoad(x, y) {
  const limit = drawnRoadWidth() / 2 + 1.5;
  for (const road of state.roads) {
    for (const [dx, dy] of WALKER_BODY) {
      if (screenRoadHit({ x: x + dx, y: y + dy }, road).dist < limit) {
        return true;
      }
    }
  }
  return false;
}

function walkerOnRoof(x, y, base, roofHalf) {
  if (y - 8 > base.y + 4) {
    return false;
  }
  return Math.abs(x - base.x) < roofHalf + 6 && y - 20 < base.y + 6;
}

function personStand(building, person) {
  const base = worldToScreen(building.center, camera);
  const roofHalf = building.w * 0.66 * camera.zoom;
  const pace = Math.max(-48, Math.min(48, person.along * camera.zoom));
  const groundY = base.y + 18;
  if (state.roads.length === 0) {
    return { x: base.x + roofHalf + 18 + pace, y: groundY };
  }
  let nearest = null;
  for (const road of state.roads) {
    const hit = screenRoadHit(base, road);
    if (!nearest || hit.dist < nearest.dist) {
      nearest = hit;
    }
  }
  let nx = base.x - nearest.closest.x;
  let ny = base.y - nearest.closest.y;
  const nlen = Math.hypot(nx, ny);
  if (nlen < 1) {
    nx = -nearest.tangent.y;
    ny = nearest.tangent.x;
  } else {
    nx /= nlen;
    ny /= nlen;
  }
  const gap = drawnRoadWidth() / 2 + 26;
  let x = nearest.closest.x + nx * gap + nearest.tangent.x * pace;
  let y = nearest.closest.y + ny * gap + nearest.tangent.y * pace;
  const push = (ox, oy, sx, sy) => {
    let px = sx;
    let py = sy;
    for (let i = 0; i < 14; i += 1) {
      if (!walkerOnRoad(px, py) && !walkerOnRoof(px, py, base, roofHalf)) {
        return { x: px, y: py, ok: true };
      }
      px += ox * 8;
      py += oy * 8;
    }
    return { x: px, y: py, ok: false };
  };
  let placed = push(nx, ny, x, y);
  if (!placed.ok) {
    placed = push(-nx, -ny, x, y);
  }
  if (!placed.ok || walkerOnRoad(placed.x, placed.y)) {
    const side = nx < 0 ? -1 : 1;
    placed = push(side, 0, base.x + side * (roofHalf + 28), groundY);
  }
  return placed;
}

function drawActors() {
  for (const car of life.cars) {
    const road = state.roads.find((item) => item.id === car.roadId);
    if (!road) {
      continue;
    }
    const travel = carAlong(road, car);
    if (!travel) {
      continue;
    }
    const point = worldToScreen(
      {
        x: road.start.x + (road.end.x - road.start.x) * (travel.along / travel.len),
        y: road.start.y + (road.end.y - road.start.y) * (travel.along / travel.len),
      },
      camera
    );
    const from = worldToScreen(road.start, camera);
    const to = worldToScreen(road.end, camera);
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
    drawVehicle(car.color);
    ctx.restore();
  }
  for (const person of life.people) {
    const building = state.buildings.find((item) => item.id === person.buildingId);
    if (!building) {
      continue;
    }
    const stand = personStand(building, person);
    const swing = Math.sin(person.along * 1.4) * 4;
    ctx.save();
    ctx.translate(stand.x, stand.y);
    drawWalker(person.color, swing);
    ctx.restore();
  }
}

function draw(now = 0) {
  const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
  lastFrame = now || lastFrame;
  stepLife(life, state.roads, state.buildings, dt);
  resizeCanvasToDisplaySize();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGround();
  drawPlacedDecorations("park", "plaza", "lake");
  drawBuildings();
  drawTrees();

  for (const chain of roadChains(state.roads)) {
    drawRoadPath(chain, COLOR_ROAD, false);
  }
  drawRoadMarkings();
  drawParkCanopy();

  if (input.drawingRoad && input.drag) {
    const previewPoints = previewRoadPoints(input.drag, state.roads);
    if (previewPoints.length >= 2) {
      drawRoadPath(previewPoints, COLOR_ROAD_PREVIEW, true);
      for (let i = 0; i < previewPoints.length - 1; i += 1) {
        drawCenterLine(previewPoints[i], previewPoints[i + 1], state.intersections);
      }
    }
  }

  if (decorate.tool === "erase" && input.hoverWorld) {
    const hovered = roadAt(input.hoverWorld, roadPickReach());
    if (hovered) {
      drawRoadPath([hovered.start, hovered.end], "#c44747", true);
    }
  }

  drawPlacedDecorations(
    "tree",
    "fountain",
    "bench",
    "statue",
    "waterfall",
    "bridge",
    "tunnel",
    "overpass",
    "lookout",
    "fair",
    "hall"
  );
  drawActors();
  drawDecorationGhost();
  placeOfferCard();
  requestAnimationFrame(draw);
}

function getScreenPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * window.devicePixelRatio;
  const y = (event.clientY - rect.top) * window.devicePixelRatio;
  return { x, y };
}

function screenDistance(a, b) {
  if (!a || !b) {
    return Infinity;
  }
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function syncDecorateButtons() {
  const placement = getPlacement();
  const pairs = [
    [placeTreeBtn, decorate.tool === "place" && placement?.kind === "tree"],
    [placeParkBtn, decorate.tool === "place" && placement?.kind === "park"],
    [placeFountainBtn, decorate.tool === "place" && placement?.kind === "fountain"],
    [moveDecoBtn, decorate.tool === "move"],
    [deleteDecoBtn, decorate.tool === "delete"],
    [eraseRoadBtn, decorate.tool === "erase"],
  ];
  for (const [button, active] of pairs) {
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

function resetDecorateTool(announce) {
  const leavingErase = decorate.tool === "erase";
  const active = decorate.tool !== "road" || getPlacement() != null;
  cancelPlacement();
  decorate.tool = "road";
  decorate.movingId = null;
  decorate.previewCenter = null;
  decorate.pointerStart = null;
  syncDecorateButtons();
  setModeUI("idle");
  canvas.style.cursor = "crosshair";
  if (announce && active) {
    if (leavingErase) {
      setStatus("도로 그리기로 돌아갔습니다.", "info");
      showToast("도로 그리기", "info");
    } else {
      setStatus("배치를 취소했습니다.", "info");
      showToast("배치 취소", "info");
    }
  }
}

function selectPlace(kind) {
  const started = beginPlacement(kind);
  if (!started.ok) {
    setStatus("고를 수 없는 장식입니다.", "err");
    showToast("고를 수 없는 장식", "err");
    return;
  }
  decorate.tool = "place";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  setModeUI("place");
  canvas.style.cursor = "copy";
  const spec = getDecorationSpec(kind);
  setStatus(`${spec.label} 배치 · 빈 곳을 클릭하세요.`, "info");
}

function selectMoveTool() {
  cancelPlacement();
  decorate.tool = "move";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  setModeUI("move");
  canvas.style.cursor = "grab";
  setStatus("옮길 장식을 끌어 주세요.", "info");
}

function selectDeleteTool() {
  cancelPlacement();
  decorate.tool = "delete";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  setModeUI("delete");
  canvas.style.cursor = "not-allowed";
  setStatus("지울 장식을 클릭하세요.", "info");
}

function selectEraseTool() {
  if (decorate.tool === "erase") {
    resetDecorateTool(true);
    return;
  }
  cancelPlacement();
  decorate.tool = "erase";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  setModeUI("erase");
  canvas.style.cursor = "not-allowed";
  setStatus("지울 도로 구간을 클릭하세요.", "info");
}

function roadPickReach() {
  const pixels = drawnRoadWidth() / 2 + 10;
  return pixels / (camera.zoom * 0.7);
}

function eraseAt(world) {
  const hit = roadAt(world, roadPickReach());
  if (!hit) {
    setStatus("지울 도로가 없습니다.", "info");
    showToast("도로가 없는 곳입니다", "info");
    return;
  }
  pushHistory();
  const result = eraseRoad(hit.id);
  if (!result.ok) {
    dropLastHistory();
    return;
  }
  setStatus("도로 구간을 지웠습니다. 다시 드래그하면 도로를 그립니다.", "ok");
  showToast("도로 구간 삭제", "ok");
  refreshHud();
}

function rejectPlacement(reason) {
  const message = BLOCK_REASON[reason] || "놓을 수 없습니다";
  setStatus(message, "err");
  showToast(message, "err");
}

function placeAt(world) {
  const placement = getPlacement();
  if (!placement) {
    rejectPlacement("no_draft");
    return;
  }
  const blocked = placementBlockReason(placement.kind, world);
  if (blocked) {
    rejectPlacement(blocked);
    return;
  }
  pushHistory();
  const result = commitPlacement(world);
  if (!result.ok) {
    dropLastHistory();
    rejectPlacement(result.reason);
    return;
  }
  const spec = getDecorationSpec(result.decoration.kind);
  setStatus(`${spec.label} 배치`, "ok");
  showToast(`${spec.label} 배치`, "ok");
  input.hoverWorld = null;
  resetDecorateTool(false);
  refreshHud();
}

function moveAt(id, world) {
  const blocked = placementBlockReason(
    state.decorations.find((item) => item.id === id)?.kind,
    world,
    id
  );
  if (blocked) {
    rejectPlacement(blocked);
    return;
  }
  pushHistory();
  const result = moveDecoration(id, world);
  if (!result.ok) {
    dropLastHistory();
    rejectPlacement(result.reason);
    return;
  }
  setStatus("장식을 옮겼습니다.", "ok");
  showToast("장식 이동", "ok");
  refreshHud();
}

function deleteAt(world) {
  const hit = decorationAt(world);
  if (!hit) {
    setStatus("지울 장식이 없습니다.", "info");
    showToast("장식이 없는 곳입니다", "info");
    return;
  }
  const spec = getDecorationSpec(hit.kind);
  pushHistory();
  if (!deleteDecoration(hit.id)) {
    dropLastHistory();
    return;
  }
  setStatus(`${spec?.label ?? "장식"} 삭제`, "ok");
  showToast("장식을 지웠습니다", "ok");
  refreshHud();
}

function performUndo() {
  const ok = undo();
  decorate.movingId = null;
  decorate.previewCenter = null;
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

function beginPan(screen) {
  input.panning = true;
  input.panStartScreen = screen;
  input.panStartOffset = { x: camera.offsetX, y: camera.offsetY };
  setModeUI("pan");
}

function beginRoadDrag(world) {
  cancelPlacement();
  decorate.tool = "road";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  input.drawingRoad = true;
  input.drag = createRoadDrag(world);
  input.hoverWorld = null;
  setModeUI("draw");
  canvas.style.cursor = "crosshair";
}

function restoreToolMode() {
  if (decorate.tool === "place") {
    setModeUI("place");
    canvas.style.cursor = "copy";
  } else if (decorate.tool === "move") {
    setModeUI("move");
    canvas.style.cursor = "grab";
  } else if (decorate.tool === "delete") {
    setModeUI("delete");
    canvas.style.cursor = "not-allowed";
  } else if (decorate.tool === "erase") {
    setModeUI("erase");
    canvas.style.cursor = "not-allowed";
  } else {
    setModeUI("idle");
    canvas.style.cursor = "crosshair";
  }
}

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 2) {
    beginPan(getScreenPoint(event));
    return;
  }

  if (event.button !== 0) {
    return;
  }

  const screen = getScreenPoint(event);
  const world = screenToWorld(screen, camera);
  input.pressing = true;
  decorate.pointerStart = screen;

  if (decorate.tool === "place") {
    input.hoverWorld = world;
    return;
  }

  if (decorate.tool === "move") {
    const hit = decorationAt(world);
    if (!hit) {
      setStatus("옮길 장식을 집으세요.", "info");
      showToast("장식을 먼저 집으세요", "info");
      return;
    }
    decorate.movingId = hit.id;
    decorate.previewCenter = { ...hit.center };
    canvas.style.cursor = "grabbing";
    return;
  }

  if (decorate.tool === "delete" || decorate.tool === "erase") {
    return;
  }

  if (outsideBoard(world)) {
    beginPan(screen);
    return;
  }

  beginRoadDrag(world);
});

canvas.addEventListener("mousemove", (event) => {
  const screen = getScreenPoint(event);

  if (input.panning && input.panStartScreen && input.panStartOffset) {
    camera.offsetX = input.panStartOffset.x + (screen.x - input.panStartScreen.x);
    camera.offsetY = input.panStartOffset.y + (screen.y - input.panStartScreen.y);
    return;
  }

  if (decorate.tool === "move" && decorate.movingId) {
    decorate.previewCenter = screenToWorld(screen, camera);
    return;
  }

  if (
    input.pressing &&
    !input.drawingRoad &&
    (decorate.tool === "place" || decorate.tool === "erase") &&
    decorate.pointerStart &&
    screenDistance(decorate.pointerStart, screen) >= 14
  ) {
    beginRoadDrag(screenToWorld(decorate.pointerStart, camera));
  }

  if ((decorate.tool === "place" || decorate.tool === "erase") && !input.drawingRoad) {
    input.hoverWorld = screenToWorld(screen, camera);
    return;
  }

  if (!input.drawingRoad || !input.drag) {
    return;
  }

  const world = screenToWorld(screen, camera);
  input.drag = updateRoadDrag(input.drag, world, ROAD_RULES.snapDeg);
});

window.addEventListener("mouseup", (event) => {
  input.pressing = false;
  if (input.panning) {
    input.panning = false;
    decorate.pointerStart = null;
    restoreToolMode();
    return;
  }

  if (event.button === 2) {
    return;
  }

  const screen = getScreenPoint(event);
  const world = screenToWorld(screen, camera);
  const click = screenDistance(decorate.pointerStart, screen) < 14;

  if (decorate.tool === "place" && event.button === 0) {
    decorate.pointerStart = null;
    if (click) {
      placeAt(world);
    }
    return;
  }

  if (decorate.tool === "move" && event.button === 0 && decorate.movingId) {
    const id = decorate.movingId;
    const next = decorate.previewCenter ? { ...decorate.previewCenter } : world;
    decorate.movingId = null;
    decorate.previewCenter = null;
    decorate.pointerStart = null;
    canvas.style.cursor = "grab";
    moveAt(id, next);
    return;
  }

  if (decorate.tool === "delete" && event.button === 0) {
    decorate.pointerStart = null;
    if (click) {
      deleteAt(world);
    }
    return;
  }

  if (decorate.tool === "erase" && event.button === 0) {
    decorate.pointerStart = null;
    if (click) {
      eraseAt(world);
    }
    return;
  }

  if (!input.drawingRoad || !input.drag) {
    return;
  }

  if (input.drawingRoad && input.drag && screenDistance(decorate.pointerStart, screen) < 14) {
    input.drawingRoad = false;
    input.drag = null;
    decorate.pointerStart = null;
    setModeUI("idle");
    return;
  }

  pushHistory();
  const result = commitRoadDrag(input.drag);
  if (!result.ok) {
    dropLastHistory();
    if (result.reason === "detached") {
      const msg = "기존 길과 떨어진 도로는 만들지 않습니다.";
      setStatus(msg, "info");
      showToast("기존 길에 이어 그리세요", "info");
    } else {
      const msg = "도로가 너무 짧아 생기지 않았습니다.";
      setStatus(msg, "err");
      showToast("도로가 너무 짧습니다", "err");
    }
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
    const nextZoom = Math.max(0.5, Math.min(8, camera.zoom * (delta > 0 ? 0.92 : 1.08)));
    camera.zoom = nextZoom;
    const after = worldToScreen(before, camera);
    const pointer = getScreenPoint(event);
    camera.offsetX += pointer.x - after.x;
    camera.offsetY += pointer.y - after.y;
  },
  { passive: false }
);

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const modal = document.getElementById("offerModal");
    if (modal && !modal.hidden) {
      dismissOffer();
      refreshHud();
      return;
    }
    resetDecorateTool(true);
    return;
  }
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
  cancelPlacement();
  decorate.tool = "road";
  decorate.movingId = null;
  decorate.previewCenter = null;
  syncDecorateButtons();
  setModeUI("idle");
  canvas.style.cursor = "crosshair";
  setStatus("초기화 완료 (Undo로 복구 가능)", "info");
  setSaveStatus("");
  showToast("월드 초기화", "info");
  refreshHud();
});

placeTreeBtn.addEventListener("click", () => selectPlace("tree"));
placeParkBtn.addEventListener("click", () => selectPlace("park"));
placeFountainBtn.addEventListener("click", () => selectPlace("fountain"));
cancelPlaceBtn.addEventListener("click", () => resetDecorateTool(true));
moveDecoBtn.addEventListener("click", () => selectMoveTool());
deleteDecoBtn.addEventListener("click", () => selectDeleteTool());
eraseRoadBtn.addEventListener("click", () => selectEraseTool());

undoBtn.addEventListener("click", () => {
  performUndo();
});

hudToggleBtn.addEventListener("click", () => {
  const collapsed = hudEl.classList.toggle("is-collapsed");
  hudToggleBtn.textContent = collapsed ? "펼치기" : "접기";
  hudToggleBtn.setAttribute("aria-expanded", String(!collapsed));
});

setModeUI("idle");
setStatus("도로를 드래그해 도시를 만들어 보세요. 휠로 더 가까이 볼 수 있습니다.", "info");
refreshHud();
loadTextures().then(() => {
  draw();
});
