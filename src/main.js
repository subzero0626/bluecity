import * as THREE from "three";
import { CarSystem } from "./cars.js";
import { StrokeHistory } from "./history.js";
import { mapMat } from "./materials.js";
import { damp, motionMs } from "./motion.js";
import { createPanController } from "./pan-camera.js";
import { PropPlacer } from "./props.js";
import { RoadNetwork } from "./roads.js";
import {
  cellLengthForAngle,
  resolveStrokeStart,
  snapAngleRad,
  snapSegmentWithConnect,
} from "./snap.js";
import {
  captureSnapshot,
  loadSlot,
  readSlotMeta,
  writeSlot,
} from "./save.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  CONNECT_RADIUS,
  MAX_CELLS,
  PAN_CLAMP_EMPTY_HALF,
  PAN_CLAMP_KEEP_FRAC,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_WHEEL_STEP,
  copy,
  motion,
  saveSlot,
  tokens,
} from "./tokens.js";
import { fadeOpacity } from "./fade.js";

const canvas = document.getElementById("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(tokens.bg, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);

let frustum = CAMERA_FRUSTUM;
let frustumTarget = CAMERA_FRUSTUM;
const camera = new THREE.OrthographicCamera(
  -frustum,
  frustum,
  frustum,
  -frustum,
  0.1,
  200
);
const lookAt = new THREE.Vector3(0, 0, 0);
const camOffset = new THREE.Vector3(14, 17, 14);
camera.position.copy(lookAt).add(camOffset);
camera.lookAt(lookAt);

const ambient = new THREE.AmbientLight(0xffffff, 1.0);
const sun = new THREE.DirectionalLight(0xffffff, 0.22);
sun.position.set(8, 16, 6);
scene.add(ambient, sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  mapMat(tokens.ground)
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const roads = new RoadNetwork(scene);
const cars = new CarSystem(scene);
const props = new THREE.Group();
scene.add(props);
const placer = new PropPlacer(props, () => roads.segments);

const emptyHint = document.getElementById("empty-hint");
const cameraHint = document.getElementById("camera-hint");
const denyFlash = document.getElementById("deny-flash");
const CAMERA_HINT_KEY = "bluecity-camera-hint-seen";
let cameraHintArmed = false;
wireHints();

const history = new StrokeHistory({
  roads,
  cars,
  propsGroup: props,
  placer,
  onEmptyChange: (empty) => {
    if (empty) {
      hideCameraHint(true);
      showEmptyHint();
    } else {
      hideEmptyHint();
    }
  },
});

/** HUD tools: draw | select | erase (keys 1/2/3). */
let activeTool = "draw";
/** @type {{ kind: string, ref: object, label: string } | null} */
let selection = null;

wireTools();
wireSaveMenu();
wireHistoryKeys();
applyToolCursor();

// Backlog 12: start empty — no seed road so hint can show.
showEmptyHint();

const pointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

let drawing = false;
let start = null;
let lastSnapped = null;

function applyFrustum() {
  const a = window.innerWidth / Math.max(1, window.innerHeight);
  camera.left = -frustum * a;
  camera.right = frustum * a;
  camera.top = frustum;
  camera.bottom = -frustum;
  camera.updateProjectionMatrix();
  // 2px nudge → world (ortho: worldPerPx = 2*frustum / height)
  roads.setPixelScale((2 * frustum) / Math.max(1, window.innerHeight));
  cars.setViewContext({
    frustum,
    viewH: Math.max(1, window.innerHeight),
    camera,
    props,
  });
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  applyFrustum();
}
window.addEventListener("resize", resize);
resize();

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    frustumTarget = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, frustumTarget * (1 + e.deltaY * ZOOM_WHEEL_STEP))
    );
    dismissCameraHint("wheel");
  },
  { passive: false }
);

function worldFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
    return { x: hitPoint.x, z: hitPoint.z };
  }
  return null;
}

function applyLookAt() {
  camera.position.set(
    lookAt.x + camOffset.x,
    lookAt.y + camOffset.y,
    lookAt.z + camOffset.z
  );
  camera.lookAt(lookAt);
}

function translateCameraXZ(dx, dz) {
  lookAt.x += dx;
  lookAt.z += dz;
  applyLookAt();
}

/**
 * Frustum-aware look-at clamp: view must keep overlapping content.
 * Iso lookAt is the ground hit at screen center — pad must stay < viewHalf.
 */
function panBounds() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let any = false;
  for (const seg of roads.segments) {
    for (const p of [seg.start, seg.end]) {
      any = true;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
  }
  props.traverse((obj) => {
    if (obj === props || obj.parent !== props) return;
    any = true;
    const r = obj.userData?.radius || CELL_L * 0.2;
    minX = Math.min(minX, obj.position.x - r);
    maxX = Math.max(maxX, obj.position.x + r);
    minZ = Math.min(minZ, obj.position.z - r);
    maxZ = Math.max(maxZ, obj.position.z + r);
  });
  if (!any) {
    const h = PAN_CLAMP_EMPTY_HALF;
    return { minX: -h, maxX: h, minZ: -h, maxZ: h };
  }

  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const viewHalfX = frustum * aspect;
  const viewHalfZ = frustum;
  const keepX = viewHalfX * PAN_CLAMP_KEEP_FRAC;
  const keepZ = viewHalfZ * PAN_CLAMP_KEEP_FRAC;

  let loX = minX - viewHalfX + keepX;
  let hiX = maxX + viewHalfX - keepX;
  let loZ = minZ - viewHalfZ + keepZ;
  let hiZ = maxZ + viewHalfZ - keepZ;
  // Tiny map: pin lookAt to content center so flick cannot empty the view.
  if (loX > hiX) {
    const cx = (minX + maxX) / 2;
    loX = hiX = cx;
  }
  if (loZ > hiZ) {
    const cz = (minZ + maxZ) / 2;
    loZ = hiZ = cz;
  }
  return { minX: loX, maxX: hiX, minZ: loZ, maxZ: hiZ };
}

const pan = createPanController({
  worldFromEvent,
  translateXZ: translateCameraXZ,
  getBounds: panBounds,
  getLookAt: () => ({ x: lookAt.x, z: lookAt.z }),
  setLookAt: (x, z) => {
    lookAt.x = x;
    lookAt.z = z;
    applyLookAt();
  },
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("pointerdown", (e) => {
  if (pan.onPointerDown(e)) {
    canvas.classList.add("cursor-pan");
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 2) dismissCameraHint("pan-right");
    return;
  }
  if (e.button !== 0) return;
  const p = worldFromEvent(e);
  if (!p) return;

  if (activeTool === "select") {
    handleSelectAt(p);
    return;
  }
  if (activeTool === "erase") {
    eraseAt(p);
    return;
  }

  const resolved = resolveStrokeStart(p, roads.segments);
  if (!resolved) {
    pulseDeny("attach");
    return;
  }
  hideEmptyHint();
  canvas.setPointerCapture(e.pointerId);
  drawing = true;
  start = resolved.start;
  lastSnapped = null;
});

canvas.addEventListener("pointermove", (e) => {
  if (pan.onPointerMove(e)) return;
  if (!drawing || !start) return;
  const p = worldFromEvent(e);
  if (!p) return;
  lastSnapped = snapSegmentWithConnect(start, p, roads.segments);
  const overLimit = isStrokeOverLimit(start, p);
  roads.setPreview(start, lastSnapped, { overLimit });
});

canvas.addEventListener("pointerup", (e) => {
  if (pan.active) {
    pan.onPointerUp(e);
    canvas.classList.remove("cursor-pan");
    applyToolCursor();
    return;
  }
  if (!drawing) return;
  drawing = false;
  const p = worldFromEvent(e) || (lastSnapped && lastSnapped.end);
  if (start && p) {
    const snapped = snapSegmentWithConnect(start, p, roads.segments);
    if (!snapped || snapped.cells < 1) {
      pulseDeny("snap");
    } else {
      const seg = roads.commit(start, snapped);
      if (seg) {
        const carsBefore = cars.cars.length;
        cars.onRoadAdded(seg, roads);
        const newCars = cars.cars.slice(carsBefore);
        // fillBesideSegment already gap-fills near this stroke.
        const placed = placer.fillBesideSegment(seg);
        history.pushStroke(seg, placed, newCars);
        queueCameraHintAfterStroke();
      }
    }
  }
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

canvas.addEventListener("pointercancel", () => {
  pan.cancel();
  canvas.classList.remove("cursor-pan");
  applyToolCursor();
  drawing = false;
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

/** Design B: empty-map + first-run camera hints (queue max 1). */
function wireHints() {
  if (emptyHint) {
    emptyHint.textContent = copy.emptyHint;
    emptyHint.hidden = true;
    emptyHint.classList.remove("is-in", "is-out");
  }
  if (cameraHint) {
    cameraHint.textContent = copy.cameraHint;
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-in", "is-out");
  }
}

function showEmptyHint() {
  if (!emptyHint) return;
  hideCameraHint(true);
  emptyHint.hidden = false;
  emptyHint.classList.remove("is-out");
  void emptyHint.offsetWidth;
  emptyHint.classList.add("is-in");
}

function hideEmptyHint() {
  if (!emptyHint || emptyHint.hidden) return;
  if (emptyHint.classList.contains("is-out")) return;
  emptyHint.classList.remove("is-in");
  emptyHint.classList.add("is-out");
  const done = () => {
    emptyHint.hidden = true;
    emptyHint.classList.remove("is-out");
    emptyHint.removeEventListener("transitionend", done);
  };
  emptyHint.addEventListener("transitionend", done);
  setTimeout(done, motion.emptyHintOutMs + 40);
}

function queueCameraHintAfterStroke() {
  if (localStorage.getItem(CAMERA_HINT_KEY) === "1") return;
  if (cameraHintArmed) return;
  cameraHintArmed = true;
  // after empty-hint out
  setTimeout(() => {
    if (roads.segments.length < 1) return;
    if (localStorage.getItem(CAMERA_HINT_KEY) === "1") return;
    showCameraHint();
  }, motion.emptyHintOutMs + 60);
}

function showCameraHint() {
  if (!cameraHint || !emptyHint?.hidden) return;
  cameraHint.hidden = false;
  cameraHint.classList.remove("is-out");
  void cameraHint.offsetWidth;
  cameraHint.classList.add("is-in");
}

function dismissCameraHint() {
  if (!cameraHint || cameraHint.hidden) return;
  hideCameraHint(false);
  try {
    localStorage.setItem(CAMERA_HINT_KEY, "1");
  } catch {
    /* ignore quota */
  }
}

function hideCameraHint(immediate) {
  if (!cameraHint) return;
  if (immediate || cameraHint.hidden) {
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-in", "is-out");
    return;
  }
  if (cameraHint.classList.contains("is-out")) return;
  cameraHint.classList.remove("is-in");
  cameraHint.classList.add("is-out");
  const done = () => {
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-out");
    cameraHint.removeEventListener("transitionend", done);
  };
  cameraHint.addEventListener("transitionend", done);
  setTimeout(done, motion.emptyHintOutMs + 40);
}

/** Over MAX_CELLS drag along snapped ray → snap-deny feedback. */
function isStrokeOverLimit(from, pointer) {
  const dx = pointer.x - from.x;
  const dz = pointer.z - from.z;
  const angle = snapAngleRad(Math.atan2(dz, dx));
  const cell = cellLengthForAngle(angle);
  const projected = Math.max(0, dx * Math.cos(angle) + dz * Math.sin(angle));
  return projected > MAX_CELLS * cell * 1.02;
}

/**
 * Accent-only deny — no red.
 * kind "snap" → 140ms snap-deny; otherwise general deny-pulse 180ms.
 */
function pulseDeny(kind = "general") {
  if (denyFlash) {
    denyFlash.classList.remove("is-pulse", "is-snap-deny");
    void denyFlash.offsetWidth;
    denyFlash.classList.add(kind === "snap" ? "is-snap-deny" : "is-pulse");
  }
  if (kind === "snap" || kind === "attach") roads.triggerSnapDeny();
}

/**
 * Corner menu → inline save sheet (slot 1).
 * S/L shortcuts · Esc closes menu first (toast > save-menu).
 */
function wireSaveMenu() {
  const btn = document.getElementById("hud-menu");
  const sheet = document.getElementById("save-sheet");
  const saveBtn = document.getElementById("save-btn");
  const loadBtn = document.getElementById("load-btn");
  const statusEl = document.getElementById("save-status");
  const toastEl = document.getElementById("toast-fail");
  if (!btn || !sheet || !saveBtn || !loadBtn || !statusEl) return;

  saveBtn.textContent = saveSlot.copySave;
  loadBtn.textContent = saveSlot.copyLoad;

  let menuOpen = false;
  let overwriteArmed = false;
  let flashTimer = 0;
  let toastTimer = 0;
  let busy = false;

  function refreshStatus(text) {
    const meta = readSlotMeta();
    if (text) {
      statusEl.textContent = text;
      return;
    }
    if (meta.empty) {
      statusEl.textContent = saveSlot.copyEmpty;
      overwriteArmed = false;
    } else {
      statusEl.textContent = saveSlot.copySaveOk;
    }
  }

  function flashStatus(copy) {
    statusEl.textContent = copy;
    statusEl.classList.remove("is-flash");
    void statusEl.offsetWidth;
    statusEl.classList.add("is-flash");
    window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => {
      statusEl.classList.remove("is-flash");
    }, motionMs(motion.saveFlashMs) + 20);
  }

  function showFailToast(copy) {
    if (!toastEl) {
      statusEl.textContent = copy;
      pulseDeny("general");
      return;
    }
    toastEl.hidden = false;
    toastEl.textContent = copy;
    toastEl.classList.remove("is-show", "is-ink");
    void toastEl.offsetWidth;
    toastEl.classList.add("is-show");
    pulseDeny("general");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add("is-ink");
    }, motionMs(motion.saveFlashMs));
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-show", "is-ink");
      toastEl.hidden = true;
    }, motionMs(motion.toastFailHoldMs));
  }

  function openMenu() {
    menuOpen = true;
    sheet.hidden = false;
    void sheet.offsetWidth;
    sheet.classList.add("is-open");
    btn.classList.add("is-selected");
    btn.setAttribute("aria-expanded", "true");
    refreshStatus();
  }

  function closeMenu() {
    if (!menuOpen) return false;
    menuOpen = false;
    sheet.classList.remove("is-open");
    btn.classList.remove("is-selected");
    btn.setAttribute("aria-expanded", "false");
    const done = () => {
      if (!menuOpen) sheet.hidden = true;
      sheet.removeEventListener("transitionend", done);
    };
    sheet.addEventListener("transitionend", done);
    window.setTimeout(done, motionMs(motion.saveMenuMs) + 40);
    overwriteArmed = false;
    return true;
  }

  function doSave() {
    if (busy) return;
    const meta = readSlotMeta();
    if (!meta.empty && !overwriteArmed) {
      overwriteArmed = true;
      refreshStatus(saveSlot.copyOverwrite);
      return;
    }
    try {
      writeSlot(captureSnapshot(roads, props));
      overwriteArmed = false;
      flashStatus(saveSlot.copySaveOk);
    } catch {
      showFailToast(saveSlot.copySaveFail);
    }
  }

  async function doLoad() {
    if (busy) return;
    const meta = readSlotMeta();
    if (meta.empty) {
      pulseDeny("general");
      refreshStatus(saveSlot.copyEmpty);
      return;
    }
    busy = true;
    try {
      const result = await loadSlot({
        roads,
        cars,
        propsGroup: props,
        placer,
        history,
        onEmptyChange: (empty) => {
          if (empty) showEmptyHint();
          else hideEmptyHint();
        },
      });
      if (result.fail) showFailToast(saveSlot.copyLoadFail);
      else if (result.empty) {
        pulseDeny("general");
        refreshStatus(saveSlot.copyEmpty);
      } else flashStatus(saveSlot.copyLoadOk);
    } catch {
      showFailToast(saveSlot.copyLoadFail);
    }
    busy = false;
  }

  btn.addEventListener("click", () => {
    if (menuOpen) closeMenu();
    else openMenu();
  });
  saveBtn.addEventListener("click", doSave);
  loadBtn.addEventListener("click", doLoad);
  refreshStatus();

  window.addEventListener("keydown", (e) => {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    const key = e.key.toLowerCase();
    if (key === "escape") {
      // --esc-order-with-toast: toast > save-menu > selection > tool
      if (toastEl && !toastEl.hidden) {
        toastEl.classList.remove("is-show", "is-ink");
        toastEl.hidden = true;
        e.preventDefault();
        return;
      }
      if (closeMenu()) {
        e.preventDefault();
        return;
      }
      if (clearSelection()) {
        e.preventDefault();
        return;
      }
      if (activeTool !== "select") {
        setTool("select");
        e.preventDefault();
      }
      return;
    }
    if (key === "s" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!menuOpen) openMenu();
      doSave();
    } else if (key === "l" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!menuOpen) openMenu();
      doLoad();
    }
  });
}

function wireHistoryKeys() {
  window.addEventListener("keydown", (e) => {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    const key = e.key.toLowerCase();
    const mod = e.metaKey || e.ctrlKey;
    if (key === "1" && !mod) {
      e.preventDefault();
      setTool("draw");
      return;
    }
    if (key === "2" && !mod) {
      e.preventDefault();
      setTool("select");
      return;
    }
    if (key === "3" && !mod) {
      e.preventDefault();
      setTool("erase");
      return;
    }
    // Design tokens: Z / Shift+Z (also Ctrl/Cmd+Z)
    if (key === "z" && !e.shiftKey && (mod || !e.altKey)) {
      if (!mod && e.target && /input|textarea/i.test(e.target.tagName)) return;
      e.preventDefault();
      history.undo();
    } else if ((key === "z" && e.shiftKey) || (mod && key === "y")) {
      e.preventDefault();
      history.redo();
    }
  });
}

/** Bottom tools + color-only selected (no underline bar). */
function wireTools() {
  const nav = document.getElementById("hud-tools");
  if (!nav) return;
  nav.querySelectorAll(".hud-tool").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tool = btn.getAttribute("data-tool");
      if (tool) setTool(tool);
    });
  });
}

function setTool(tool) {
  if (tool !== "draw" && tool !== "select" && tool !== "erase") return;
  if (activeTool === tool) return;
  activeTool = tool;
  drawing = false;
  roads.clearPreview();
  clearSelection();
  const nav = document.getElementById("hud-tools");
  if (nav) {
    nav.querySelectorAll(".hud-tool").forEach((btn) => {
      const on = btn.getAttribute("data-tool") === tool;
      btn.classList.toggle("is-selected", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  applyToolCursor();
}

function applyToolCursor() {
  canvas.classList.remove("cursor-draw", "cursor-select", "cursor-erase", "cursor-pan");
  canvas.classList.add(
    activeTool === "erase"
      ? "cursor-erase"
      : activeTool === "select"
        ? "cursor-select"
        : "cursor-draw"
  );
}

function clearSelection() {
  if (!selection) return false;
  if (selection.kind === "prop" && selection.ref?.userData) {
    selection.ref.userData.selected = false;
    // restore scale if we bumped for outline read
    if (selection.ref.userData._selScale) {
      selection.ref.scale.setScalar(selection.ref.userData._selScale);
      delete selection.ref.userData._selScale;
    }
  }
  selection = null;
  const label = document.getElementById("select-label");
  if (label) {
    label.hidden = true;
    label.textContent = "";
  }
  return true;
}

function handleSelectAt(p) {
  clearSelection();
  // Prefer props over roads.
  let best = null;
  let bestD = CONNECT_RADIUS;
  for (const obj of props.children) {
    const d = Math.hypot(obj.position.x - p.x, obj.position.z - p.z);
    const r = (obj.userData?.radius || CELL_L * 0.3) + 0.2;
    if (d < r && d < bestD) {
      best = { kind: "prop", ref: obj, label: labelForProp(obj) };
      bestD = d;
    }
  }
  if (!best) {
    for (const seg of roads.segments) {
      const d = distPointToSeg(p, seg);
      if (d < ROAD_HIT && d < bestD) {
        best = { kind: "road", ref: seg, label: "도로" };
        bestD = d;
      }
    }
  }
  if (!best) {
    pulseDeny("general");
    return;
  }
  selection = best;
  if (best.kind === "prop") {
    best.ref.userData.selected = true;
    best.ref.userData._selScale = best.ref.scale.x;
    best.ref.scale.setScalar((best.ref.userData._selScale || 1) * 1.06);
  }
  const label = document.getElementById("select-label");
  if (label) {
    label.textContent = best.label;
    label.hidden = false;
  }
}

function labelForProp(obj) {
  const k = obj.userData?.kind;
  if (k === "house") return "집";
  if (k === "tree") return "나무";
  if (k === "park") return "공원";
  if (k === "water") return "물";
  return "선택됨";
}

const ROAD_HIT = CONNECT_RADIUS;

async function eraseAt(p) {
  clearSelection();
  let best = null;
  let bestD = ROAD_HIT;
  for (const seg of roads.segments) {
    const d = distPointToSeg(p, seg);
    if (d < bestD) {
      best = seg;
      bestD = d;
    }
  }
  if (!best) {
    // props
    let prop = null;
    let pd = CONNECT_RADIUS;
    for (const obj of props.children) {
      const d = Math.hypot(obj.position.x - p.x, obj.position.z - p.z);
      const r = (obj.userData?.radius || CELL_L * 0.3) + 0.15;
      if (d < r && d < pd) {
        prop = obj;
        pd = d;
      }
    }
    if (!prop) {
      pulseDeny("general");
      return;
    }
    await fadeOpacity([prop], 1, 0, motionMs(motion.undoFadeMs));
    props.remove(prop);
    placer.release(prop);
    return;
  }

  const doomedCars = cars.cars.filter((c) => c.segment === best);
  if (typeof roads.ensureFadeMesh === "function") roads.ensureFadeMesh(best);
  const roots = [best.mesh, ...doomedCars.map((c) => c.mesh)].filter(Boolean);
  await fadeOpacity(roots, 1, 0, motionMs(motion.undoFadeMs));
  for (const c of doomedCars) cars.detachCar(c);
  roads.detachSegment(best);
  if (roads.segments.length === 0) showEmptyHint();
}

function distPointToSeg(p, seg) {
  const ax = seg.start.x;
  const az = seg.start.z;
  const bx = seg.end.x;
  const bz = seg.end.z;
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz || 1e-8;
  let t = ((p.x - ax) * abx + (p.z - az) * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (ax + abx * t), p.z - (az + abz * t));
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  frustum = damp(frustum, frustumTarget, motion.zoomHalfLifeMs, dt);
  applyFrustum();
  pan.update(dt);
  roads.update(dt);
  cars.update(dt, roads);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
