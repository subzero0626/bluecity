const assets = [
  { id: "house", label: "주거 블록", color: "var(--asset-house)" },
  { id: "market", label: "상업 블록", color: "var(--asset-market)" },
  { id: "park", label: "공원 블록", color: "var(--asset-park)" },
  { id: "office", label: "업무 블록", color: "var(--asset-office)" },
  { id: "port", label: "항만 블록", color: "var(--asset-port)" },
];

const paletteEl = document.getElementById("palette");
const worldEl = document.getElementById("world");
const selectionInfoEl = document.getElementById("selectionInfo");
const saveNameEl = document.getElementById("saveName");
const saveBtnEl = document.getElementById("saveBtn");
const saveListEl = document.getElementById("saveList");

const worldSize = 8;
const cells = new Map();
let selectedAsset = assets[0].id;
let selectedTile = null;

function renderPalette() {
  paletteEl.innerHTML = "";

  assets.forEach((asset) => {
    const button = document.createElement("button");
    button.className = "asset-btn";
    button.dataset.assetId = asset.id;
    if (asset.id === selectedAsset) button.classList.add("is-active");

    button.innerHTML = `
      <span class="asset-swatch" style="background: ${asset.color}"></span>
      <span>${asset.label}</span>
    `;

    button.addEventListener("click", () => {
      selectedAsset = asset.id;
      renderPalette();
    });

    paletteEl.appendChild(button);
  });
}

function toKey(x, y) {
  return `${x},${y}`;
}

function getAssetById(id) {
  return assets.find((asset) => asset.id === id);
}

function renderWorld() {
  worldEl.innerHTML = "";
  for (let y = 0; y < worldSize; y += 1) {
    for (let x = 0; x < worldSize; x += 1) {
      const tile = document.createElement("button");
      tile.className = "tile";
      tile.setAttribute("aria-label", `tile-${x}-${y}`);
      tile.dataset.x = String(x);
      tile.dataset.y = String(y);

      const cellData = cells.get(toKey(x, y));
      if (cellData) {
        tile.classList.add("has-object");
        tile.style.setProperty("--object-color", cellData.color);
      }

      tile.addEventListener("click", () => onTileClick(x, y));
      worldEl.appendChild(tile);
    }
  }
}

function onTileClick(x, y) {
  const key = toKey(x, y);
  const existing = cells.get(key);

  if (existing) {
    selectedTile = { x, y };
    updateSelectionInfo();
    renderWorldWithSelection();
    return;
  }

  const asset = getAssetById(selectedAsset);
  cells.set(key, { assetId: asset.id, label: asset.label, color: asset.color });
  selectedTile = { x, y };
  updateSelectionInfo();
  renderWorldWithSelection();
}

function updateSelectionInfo() {
  if (!selectedTile) {
    selectionInfoEl.textContent = "선택된 오브젝트 없음";
    return;
  }

  const key = toKey(selectedTile.x, selectedTile.y);
  const object = cells.get(key);

  if (!object) {
    selectionInfoEl.textContent = `타일 (${selectedTile.x}, ${selectedTile.y}) - 비어 있음`;
    return;
  }

  selectionInfoEl.textContent = `${object.label} · 좌표 (${selectedTile.x}, ${selectedTile.y})`;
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
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function saveSaves(saves) {
  localStorage.setItem("bluecity-layout-saves", JSON.stringify(saves));
}

function renderSaveList() {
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
    item.innerHTML = `
      <span>${save.name} (${save.count}개 배치)</span>
      <span class="save-time">${save.time}</span>
    `;
    saveListEl.appendChild(item);
  });
}

saveBtnEl.addEventListener("click", () => {
  const name = saveNameEl.value.trim() || "이름 없는 배치안";
  const saves = loadSaves();
  const time = new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  saves.unshift({
    name,
    count: cells.size,
    time,
  });
  saveSaves(saves.slice(0, 8));
  renderSaveList();
  saveNameEl.value = "";
});

renderPalette();
renderWorldWithSelection();
renderSaveList();
