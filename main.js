import * as THREE from "three";
import { CarSystem } from "./cars.js";
import { StrokeHistory } from "./history.js";
import { mapMat } from "./materials.js";
import { damp, motionMs } from "./motion.js";
import { createCursorController } from "./cursors.js";
import { createPanController } from "./pan-camera.js";
import { PropPlacer } from "./props.js";
import { RoadNetwork } from "./roads.js";
import { createEscController } from "./esc.js";
import { createShortcutGate } from "./shortcuts.js";
import {
  cellLengthForAngle,
  resolveStrokeStart,
  snapAngleRad,
  snapSegmentWithConnect,
} from "./snap.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  MAX_CELLS,
  PAN_CLAMP_EMPTY_HALF,
  PAN_CLAMP_KEEP_FRAC,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_WHEEL_STEP,
  copy,
  esc as escTokens,
  motion,
  resetBuildingMixRun,
  tokens,
} from "./tokens.js";
import { orderBg } from "./z-order.js";

const canvas = document.getElementById("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(tokens.bg, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);

let frustum = CAMERA_FRUSTUM;
let frustumTarget = CAMERA_FRUSTUM;
/** --zoom-pivot: cursor — keep this world point under the wheel NDC while frustum damps */
let zoomPivot = null;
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
orderBg(ground);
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
wireHud();
wireHistoryKeys();

const history = new StrokeHistory({
  roads,
  cars,
  propsGroup: props,
  placer,
  onEmptyChange: (empty) => {
    if (empty) {
      resetBuildingMixRun();
      hideCameraHint(true);
      showEmptyHint();
    } else {
      hideEmptyHint();
    }
  },
});

// Backlog 12: start empty — no seed road so hint can show.
showEmptyHint();

const pointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

let drawing = false;
let start = null;
let lastSnapped = null;
/** Space+drag pan — cursor-space-hides-draw; pan-while-drawing false. */
let spaceDown = false;
let hudHover = false;
let wasOverLimit = false;
/** Active map tool — Esc falls back to --esc-default-tool (select). */
let activeTool = "draw";
/** Selected segment ids/refs (outline). Esc clears before tool step. */
let selection = null;
/** Fail toast / deny flash treated as toast for Esc order. */
let toastUntil = 0;

function applyFrustum() {
  const a = window.innerWidth / Math.max(1, window.innerHeight);
  camera.left = -frustum * a;
  camera.right = frustum * a;
  camera.top = frustum;
  camera.bottom = -frustum;
  camera.updateProjectionMatrix();
  // 2px nudge → world (ortho: worldPerPx = 2*frustum / height)
  roads.setPixelScale((2 * frustum) / Math.max(1, window.innerHeight));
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
    const next = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, frustumTarget * (1 + e.deltaY * ZOOM_WHEEL_STEP))
    );
    if (next === frustumTarget) return;
    const under = worldFromEvent(e);
    if (under) {
      const rect = canvas.getBoundingClientRect();
      zoomPivot = {
        x: under.x,
        z: under.z,
        ndcX: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        ndcY: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      };
    } else {
      zoomPivot = null;
    }
    frustumTarget = next;
    dismissCameraHint("wheel");
  },
  { passive: false }
);

function worldFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  return worldFromNdc(pointer.x, pointer.y);
}

function worldFromNdc(ndcX, ndcY) {
  pointer.x = ndcX;
  pointer.y = ndcY;
  raycaster.setFromCamera(pointer, camera);
  if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
    return { x: hitPoint.x, z: hitPoint.z };
  }
  return null;
}

/** Hold --zoom-pivot world under the same NDC while ortho frustum changes. */
function applyZoomPivot() {
  if (!zoomPivot) return;
  const under = worldFromNdc(zoomPivot.ndcX, zoomPivot.ndcY);
  if (!under) return;
  const dx = zoomPivot.x - under.x;
  const dz = zoomPivot.z - under.z;
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) return;
  lookAt.x += dx;
  lookAt.z += dz;
  applyLookAt();
  const b = panBounds();
  if (b) {
    lookAt.x = Math.min(b.maxX, Math.max(b.minX, lookAt.x));
    lookAt.z = Math.min(b.maxZ, Math.max(b.minZ, lookAt.z));
    applyLookAt();
  }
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
  spaceHeld: () => spaceDown && !drawing,
});

const cursors = createCursorController({
  target: canvas,
  getState: () => ({
    hud: hudHover,
    deny: false,
    pan: spaceDown && !drawing,
    panActive: pan.active,
    drawing,
    tool: activeTool,
  }),
});
cursors.refresh();

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
// --zoom-double-click: off · --select-double-click: off — no zoom/reset/select special
canvas.addEventListener("dblclick", (e) => {
  e.preventDefault();
});
// --pointer-middle-autoscroll: prevent (middle = pan)
canvas.addEventListener(
  "mousedown",
  (e) => {
    if (e.button === 1) e.preventDefault();
  },
  { capture: true }
);

canvas.addEventListener("pointerdown", (e) => {
  if (pan.onPointerDown(e)) {
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 2) dismissCameraHint("pan-right");
    cursors.refresh();
    return;
  }
  if (e.button !== 0) return;
  // --draw-input: pointer · only draw tool paints roads
  if (activeTool !== "draw") return;
  const p = worldFromEvent(e);
  if (!p) return;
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
  wasOverLimit = false;
  cursors.refresh();
});

canvas.addEventListener("pointermove", (e) => {
  if (pan.onPointerMove(e)) {
    cursors.refresh();
    return;
  }
  if (!drawing || !start) {
    cursors.refresh();
    return;
  }
  const p = worldFromEvent(e);
  if (!p) return;
  lastSnapped = snapSegmentWithConnect(start, p, roads.segments);
  const overLimit = isStrokeOverLimit(start, p);
  if (overLimit && !wasOverLimit) cursors.pulseDeny(motion.denyPulseMs);
  wasOverLimit = overLimit;
  roads.setPreview(start, lastSnapped, { overLimit });
  cursors.refresh();
});

canvas.addEventListener("pointerup", (e) => {
  if (pan.active) {
    pan.onPointerUp(e);
    cursors.refresh();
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
  wasOverLimit = false;
  roads.clearPreview();
  cursors.refresh();
});

canvas.addEventListener("pointercancel", () => {
  pan.cancel();
  drawing = false;
  start = null;
  lastSnapped = null;
  wasOverLimit = false;
  roads.clearPreview();
  cursors.refresh();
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
  const ms =
    kind === "snap"
      ? motion.snapDenyMs || 140
      : motion.denyPulseMs || 180;
  toastUntil = performance.now() + ms;
  cursors.pulseDeny(ms);
}

function dismissToast() {
  toastUntil = 0;
  if (denyFlash) {
    denyFlash.classList.remove("is-pulse", "is-snap-deny");
  }
  const toastEl = document.getElementById("toast-fail");
  if (toastEl) {
    toastEl.hidden = true;
    toastEl.classList.remove("is-in");
  }
}

function setActiveTool(tool) {
  activeTool = tool;
  cursors.refresh();
}

/** Minimal HUD: corner menu — focus-ring tokens + --cursor-hud. */
function wireHud() {
  const btn = document.getElementById("hud-menu");
  if (!btn) return;
  btn.addEventListener("click", () => {
    btn.classList.toggle("is-selected");
  });
  btn.addEventListener("pointerenter", () => {
    hudHover = true;
    cursors.refresh();
  });
  btn.addEventListener("pointerleave", () => {
    hudHover = false;
    cursors.refresh();
  });
}

function wireHistoryKeys() {
  const gate = createShortcutGate({
    onClearSpace: () => {
      if (!spaceDown) return;
      spaceDown = false;
      cursors.refresh();
    },
  });
  gate.attach();

  // --focus-trap: off — never set inert / trap; Tab cycles freely.
  // --esc-order-with-toast: toast > menu > selection > tool
  const escCtl = createEscController({
    allows: (e) => gate.allows(e),
    hasToast: () => {
      if (performance.now() < toastUntil) return true;
      const toastEl = document.getElementById("toast-fail");
      return !!(toastEl && !toastEl.hidden && toastEl.classList.contains("is-in"));
    },
    dismissToast,
    hasMenu: () => {
      const btn = document.getElementById("hud-menu");
      return !!(btn && btn.classList.contains("is-selected"));
    },
    closeMenu: () => {
      const btn = document.getElementById("hud-menu");
      if (btn) btn.classList.remove("is-selected");
    },
    hasSelection: () => selection != null,
    clearSelection: () => {
      selection = null;
    },
    getTool: () => activeTool,
    setTool: setActiveTool,
    defaultTool: escTokens.defaultTool,
  });
  escCtl.attach();

  window.addEventListener("keydown", (e) => {
    // Esc handled in capture by escCtl
    if (e.key === "Escape" || e.code === "Escape") return;
    // --shortcut-ime-block · --shortcut-when: map-no-text-focus
    if (!gate.allows(e)) return;
    // --shortcut-key-repeat: ignore
    if (gate.isRepeat(e)) return;

    if (e.code === "Space") {
      e.preventDefault();
      spaceDown = true;
      cursors.refresh();
      return;
    }
    // --shortcut-ignore-caps: compare lowercased
    const key = e.key.toLowerCase();
    const mod = e.metaKey || e.ctrlKey;
    // Design tokens: Z / Shift+Z (also Ctrl/Cmd+Z)
    if (key === "z" && !e.shiftKey && (mod || !e.altKey)) {
      e.preventDefault();
      history.undo();
    } else if ((key === "z" && e.shiftKey) || (mod && key === "y")) {
      e.preventDefault();
      history.redo();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code !== "Space") return;
    // Always clear Space on keyup (even if IME just ended)
    spaceDown = false;
    cursors.refresh();
  });
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  const prevF = frustum;
  frustum = damp(frustum, frustumTarget, motion.zoomHalfLifeMs, dt);
  applyFrustum();
  if (zoomPivot && Math.abs(frustum - prevF) > 1e-8) {
    applyZoomPivot();
  } else if (zoomPivot && Math.abs(frustum - frustumTarget) < 1e-4) {
    zoomPivot = null;
  }
  pan.update(dt);
  roads.update(dt);
  cars.update(dt, roads);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
