const assets = [
  { id: "house", label: "주거 블록", color: "var(--asset-house)" },
  { id: "market", label: "상업 블록", color: "var(--asset-market)" },
  { id: "park", label: "공원 블록", color: "var(--asset-park)" },
  { id: "office", label: "업무 블록", color: "var(--asset-office)" },
  { id: "port", label: "항만 블록", color: "var(--asset-port)" },
];

const GOAL_COUNT = 8;
const WORLD_SIZE = 8;
const TILE_W = 64;
const TILE_H = 32;

const paletteEl = document.getElementById("palette");
const worldEl = document.getElementById("world");
const selectionInfoEl = document.getElementById("selectionInfo");
const saveNameEl = document.getElementById("saveName");
const saveBtnEl = document.getElementById("saveBtn");
const saveListEl = document.getElementById("saveList");
const saveStatusEl = document.getElementById("saveStatus");
const statusLineEl = document.getElementById("statusLine");
const toastEl = document.getElementById("toast");
const modePlaceBtn = document.getElementById("modePlaceBtn");
const modeSelectBtn = document.getElementById("modeSelectBtn");
const modeHintEl = document.getElementById("modeHint");
const modeChipEl = document.getElementById("modeChip");
const worldHintEl = document.getElementById("worldHint");
const progressTextEl = document.getElementById("progressText");
const progressBarEl = document.getElementById("progressBar");

const cells = new Map();
let selectedAsset = assets[0].id;
let selectedTile = null;
let mode = "place"; // place | select
let toastTimer = null;

function toKey(x, y) {
  return `${x},${y}`;
}

function getAssetById(id) {
  return assets.find((asset) => asset.id === id);
}

function tileScreenPos(x, y) {
  // classic isometric: x right-down, y left-down
  const left = (x - y) * (TILE_W / 2) + (WORLD_SIZE - 1) * (TILE_W / 4);
  const top = (x + y) * (TILE_H / 2);
  return { left, top };
}

function showToast(message, type = "info") {
  toastEl.hidden = false;
  toastEl.textContent = message;
  toastEl.className = `toast is-${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 1800);
}

function setStatus(message, type = "") {
  statusLineEl.textContent = message;
  statusLineEl.className = `status-line${type ? ` is-${type}` : ""}`;
}

function updateProgress() {
  const count = cells.size;
  const pct = Math.min(100, Math.round((count / GOAL_COUNT) * 100));
  progressTextEl.textContent = `${count} / ${GOAL_COUNT}`;
  progressBarEl.style.width = `${pct}%`;
  progressTextEl.parentElement.classList.toggle("is-complete", count >= GOAL_COUNT);
}

function updateModeUI() {
  const isPlace = mode === "place";
  modePlaceBtn.classList.toggle("is-active", isPlace);
  modeSelectBtn.classList.toggle("is-active", !isPlace);
  modeChipEl.textContent = isPlace ? "배치 모드" : "선택 모드";
  modeChipEl.classList.toggle("is-select", !isPlace);
  modeHintEl.textContent = isPlace
    ? "빈 타일에 오브젝트를 놓습니다."
    : "배치된 오브젝트를 클릭해 선택합니다.";
  worldHintEl.textContent = isPlace
    ? "배치 모드: 빈 타일 클릭으로 배치 · 점유 타일은 실패 안내"
    : "선택 모드: 점유 타일만 선택 · 빈 타일은 실패 안내";
  renderPalette();
  renderWorldWithSelection();
}

function setMode(nextMode) {
  if (mode === nextMode) return;
  mode = nextMode;
  updateModeUI();
  setStatus(
    nextMode === "place"
      ? "배치 모드 · 팔레트 오브젝트를 월드에 놓으세요"
      : "선택 모드 · 배치된 오브젝트를 클릭하세요",
    "info"
  );
  showToast(nextMode === "place" ? "배치 모드로 전환" : "선택 모드로 전환", "info");
}

function renderPalette() {
  paletteEl.innerHTML = "";
  const disabled = mode === "select";

  assets.forEach((asset) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "asset-btn";
    button.dataset.assetId = asset.id;
    button.disabled = disabled;
    if (asset.id === selectedAsset && !disabled) button.classList.add("is-active");

    button.innerHTML = `
      <span class="asset-swatch" style="background: ${asset.color}"></span>
      <span>${asset.label}</span>
    `;

    button.addEventListener("click", () => {
      if (mode !== "place") return;
      selectedAsset = asset.id;
      renderPalette();
      setStatus(`${asset.label} 선택됨 · 빈 타일을 클릭하세요`);
    });

    paletteEl.appendChild(button);
  });
}

function updateSelectionInfo() {
  if (!selectedTile) {
    selectionInfoEl.textContent = "선택된 오브젝트 없음";
    return;
  }

  const object = cells.get(toKey(selectedTile.x, selectedTile.y));
  if (!object) {
    selectionInfoEl.textContent = `타일 (${selectedTile.x}, ${selectedTile.y}) - 비어 있음`;
    return;
  }

  selectionInfoEl.textContent = `${object.label} · 좌표 (${selectedTile.x}, ${selectedTile.y})`;
}

function onTileClick(x, y) {
  const key = toKey(x, y);
  const existing = cells.get(key);

  if (mode === "place") {
    if (existing) {
      setStatus(`배치 실패 · (${x}, ${y}) 이미 점유됨`, "err");
      showToast("이미 배치된 타일입니다", "err");
      return;
    }

    const asset = getAssetById(selectedAsset);
    if (!asset) {
      setStatus("배치 실패 · 오브젝트를 먼저 선택하세요", "err");
      showToast("오브젝트를 먼저 선택하세요", "err");
      return;
    }

    cells.set(key, { assetId: asset.id, label: asset.label, color: asset.color });
    selectedTile = { x, y };
    updateSelectionInfo();
    updateProgress();
    renderWorldWithSelection();
    saveStatusEl.textContent = "";
    saveStatusEl.className = "save-status";
    setStatus(`배치 성공 · ${asset.label} @ (${x}, ${y})`, "ok");
    showToast(`${asset.label} 배치 완료`, "ok");

    if (cells.size >= GOAL_COUNT) {
      showToast(`목표 달성! ${GOAL_COUNT}개 배치 완료`, "ok");
    }
    return;
  }

  // select mode
  if (!existing) {
    setStatus(`선택 실패 · (${x}, ${y}) 비어 있음`, "err");
    showToast("빈 타일은 선택할 수 없습니다", "err");
    return;
  }

  selectedTile = { x, y };
  updateSelectionInfo();
  renderWorldWithSelection();
  setStatus(`선택됨 · ${existing.label} @ (${x}, ${y})`, "ok");
  showToast(`${existing.label} 선택`, "info");
}

function renderWorld() {
  worldEl.innerHTML = "";

  for (let y = 0; y < WORLD_SIZE; y += 1) {
    for (let x = 0; x < WORLD_SIZE; x += 1) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.setAttribute("aria-label", `tile-${x}-${y}`);
      tile.dataset.x = String(x);
      tile.dataset.y = String(y);

      const { left, top } = tileScreenPos(x, y);
      tile.style.left = `${left}px`;
      tile.style.top = `${top}px`;
      // draw order: lower (higher y+x) on top for correct overlap
      tile.style.zIndex = String(x + y + 1);

      const cellData = cells.get(toKey(x, y));
      if (cellData) {
        tile.classList.add("has-object");
        tile.style.setProperty("--object-color", cellData.color);
      }

      if (mode === "place") {
        tile.classList.add(cellData ? "is-blocked" : "is-hoverable-place");
      }

      const objectEl = document.createElement("span");
      objectEl.className = "tile__object";
      objectEl.setAttribute("aria-hidden", "true");
      tile.appendChild(objectEl);

      tile.addEventListener("click", (event) => {
        event.preventDefault();
        onTileClick(x, y);
      });

      worldEl.appendChild(tile);
    }
  }
}

function renderWorldWithSelection() {
  renderWorld();
  if (!selectedTile) return;

  const selector = `.tile[data-x="${selectedTile.x}"][data-y="${selectedTile.y}"]`;
  const selectedEl = worldEl.querySelector(selector);
  if (selectedEl) selectedEl.classList.add("is-selected");
}

function loadSaves() {
  const raw = localStorage.getItem("bluecity-layout-saves");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSaves(saves) {
  localStorage.setItem("bluecity-layout-saves", JSON.stringify(saves));
}

function renderSaveList(newestId = null) {
  const saves = loadSaves();
  saveListEl.innerHTML = "";

  if (saves.length === 0) {
    const item = document.createElement("li");
    item.textContent = "저장 기록이 없습니다.";
    saveListEl.appendChild(item);
    return;
  }

  saves.forEach((save) => {
    const item = document.createElement("li");
    if (newestId && save.id === newestId) item.classList.add("is-newest");
    item.innerHTML = `
      <span>${save.name} (${save.count}개 배치)</span>
      <span class="save-time">${save.time}</span>
    `;
    saveListEl.appendChild(item);
  });
}

function handleSave() {
  const name = saveNameEl.value.trim() || "이름 없는 배치안";
  const count = cells.size;

  if (count === 0) {
    saveStatusEl.textContent = "저장 실패 · 배치된 오브젝트가 없습니다";
    saveStatusEl.className = "save-status is-err";
    setStatus("저장 실패 · 먼저 오브젝트를 배치하세요", "err");
    showToast("저장 실패: 배치가 비어 있습니다", "err");
    return;
  }

  const saves = loadSaves();
  const time = new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const id = `${Date.now()}`;
  const entry = { id, name, count, time };

  saves.unshift(entry);
  saveSaves(saves.slice(0, 8));
  renderSaveList(id);
  saveNameEl.value = "";

  saveStatusEl.textContent = `저장 완료 · ${name} (${count}개)`;
  saveStatusEl.className = "save-status";
  setStatus(`저장 완료 · ${name}`, "ok");
  showToast(`저장됨: ${name}`, "ok");
}

modePlaceBtn.addEventListener("click", () => setMode("place"));
modeSelectBtn.addEventListener("click", () => setMode("select"));
saveBtnEl.addEventListener("click", handleSave);

updateModeUI();
updateSelectionInfo();
updateProgress();
renderSaveList();
setStatus("준비됨 · 배치할 오브젝트를 고르세요");
