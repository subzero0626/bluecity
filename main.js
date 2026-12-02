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
import { GridOverlay } from "./grid.js";
import { MAX_CELLS, cellPointsNear, isCommittable, resolveStrokeStart, snapStroke } from "./snap.js";
import * as T from "./tokens.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  PAN_CLAMP_EMPTY_HALF,
  PAN_CLAMP_KEEP_FRAC,
  ZOOM_MAX,
  ZOOM_MIN,
  copy,
  esc as escTokens,
  motion,
  resetBuildingMixRun,
  tokens,
} from "./tokens.js";
import { orderBg } from "./z-order.js";
import { RoadEconomy, toast } from "./economy.js";
import { BALANCE } from "./balance.js";

const canvas = document.getElementById("game");
/** 모바일(터치) 여부 — wireHints() 보다 먼저 선언돼야 함 */
const IS_COARSE = window.matchMedia?.("(pointer: coarse)").matches ?? false;
const COPY_CAMERA_TOUCH = "두 손가락으로 확대·축소, 빈 곳을 끌어 이동";
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true }); // stencil: 미리보기 겹침 진해짐 방지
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
  1000
);
const lookAt = new THREE.Vector3(0, 0, 0);
// 직교 카메라라 거리는 화면에 영향 없음. 가까우면 줌아웃 시 화면 아래쪽이 near 평면에 잘려
// 하얗게 비어 보였음 → 충분히 멀리 둔다.
const camOffset = new THREE.Vector3(14, 17, 14).multiplyScalar(5);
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
const grid = new GridOverlay(scene);
const ZOOM_FACTOR = T.ZOOM_WHEEL_FACTOR ?? 1.12;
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
// R1: #hud-menu hidden this round (R2 brings it back with real actions).
wireHistoryKeys();

// R4: 도로 시간 충전·방치 효율·저장
const economy = new RoadEconomy();
const MAP_KEY = "bluecity-map-v1";
let replaying = false;
const copyNoStock = () =>
  `도로가 없어요 · 다음 1칸까지 ${fmtSec(economy.secToNext)}`;
const copyStockLeft = () => `도로가 ${economy.count}칸 남았어요`;
function fmtSec(sec) {
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return m > 0 ? `${m}분 ${String(r).padStart(2, "0")}초` : `${r}초`;
}

const history = new StrokeHistory({
  roads,
  cars,
  propsGroup: props,
  placer,
  onUndone: (entry) => {
    economy.refund(entry.seg?.cells || 0);
    saveMap();
  },
  onRedone: (entry) => {
    economy.spend(entry.seg?.cells || 0);
    saveMap();
  },
  canRedo: (entry) => {
    const n = entry.seg?.cells || 0;
    if (economy.canSpend(n)) return true;
    showFailToast(`되돌리려면 도로 ${n}칸이 필요해요`);
    return false;
  },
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

// Backlog 12: start empty — no seed road so hint can show. (R4: 저장된 도시가 있으면 복원)
if (!restoreMap()) showEmptyHint();

const pointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

let drawing = false;
/** R4: 꺾이는 획 — 한 번 드래그 안에서 방향을 바꾸면 앞 조각을 확정하고 이어 그린다. */
let strokeUsed = 0; // 이번 드래그에서 앞 조각들이 쓴 칸 (아직 안 지어짐)
/** 꺾인 앞 조각들: 손을 뗄 때 한꺼번에 짓는다 */
let lockedPieces = [];
/** 마지막 포인터 이동 방향(월드) — 되돌아가기 판정용 */
const pointerVel = { x: 0, z: 0 };
let strokeGroup = 0; // 같은 드래그의 조각들 = 같은 group (되돌리기 한 번에 함께)
let strokeWasEmpty = false;
let groupSeq = Date.now() % 1e9;
/** 이번 조각에 쓸 수 있는 칸: 남은 도로 & 한 획 한도(6칸) 중 작은 쪽 */
function remainingCells() {
  return Math.max(0, Math.min(economy.count, MAX_CELLS) - strokeUsed);
}
/** 실제 도로 + 이번 획의 앞 조각들 (겹침·교차·격자 판정용) */
function strokeSegs() {
  if (!lockedPieces.length) return roads.segments;
  return roads.segments.concat(
    lockedPieces.map((p) => ({
      start: p.start,
      end: p.end,
      angle: Math.atan2(p.end.z - p.start.z, p.end.x - p.start.x),
      length: Math.hypot(p.end.x - p.start.x, p.end.z - p.start.z),
      cells: p.cells,
    }))
  );
}
/** 한도 초과 이유: 획 한도면 true, 남은 도로 부족이면 false */
function limitedByRule() {
  // 드래그 중엔 아직 칸을 안 썼으므로: 남은 도로가 6칸 이상이면 획 한도 때문
  return MAX_CELLS <= economy.count;
}
let start = null;
/** resolveStrokeStart() result for the active stroke. */
let startInfo = null;
let lastSnapped = null;
/** Last pointer world point while drawing (Shift re-evaluates preview). */
let lastPointerWorld = null;
let lastStatus = "ok";

/** R1 A5: fail reasons (copy tokens, code fallbacks while design lands). */
const COPY_OVERLAP = T.copy?.denyOverlap ?? "기존 도로와 너무 겹쳐요";
const COPY_TOO_LONG = T.copy?.denyTooLong ?? ("한 번에 " + MAX_CELLS + "칸까지 그을 수 있어요");
const COPY_OFF_ROAD = T.copy?.denyStartOffRoad ?? "기존 도로 위의 점에서 시작해요";
const COPY_OFF_GRID = T.copy?.denyOffGrid ?? "칸 점이 아닌 곳에서는 교차할 수 없어요";
const COPY_AFTER_FIRST = T.copy?.hintAfterFirst ?? "이제 도로 위의 점에서 이어 그어요";
const TOAST_MS = 1500;
const TOAST_OUT_MS = T.motion?.toastOutMs ?? 200;
const countEl = document.getElementById("draw-count");
let lastClient = { x: 0, y: 0 };
let wheelAcc = 0;
const toastEl = document.getElementById("toast-fail");
let toastTimer = 0;
let toastHideTimer = 0;
/** Space+drag pan — cursor-space-hides-draw; pan-while-drawing false. */
let spaceDown = false;
let hudHover = false;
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
    // Tick based: mouse notch = 1 tick; trackpad accumulates 100 per tick.
    let ticks;
    if (e.deltaMode === 1 || Math.abs(e.deltaY) >= 50) {
      ticks = Math.sign(e.deltaY);
    } else {
      wheelAcc += e.deltaY;
      ticks = Math.trunc(wheelAcc / 100);
      wheelAcc -= ticks * 100;
    }
    if (!ticks) return;
    const next = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, frustumTarget * Math.pow(ZOOM_FACTOR, ticks))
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
  // R1 A6: no hard clamp here — pan.update() eases back into bounds.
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
  isSuspended: () => drawing || gesture != null,
});

/* ───── 모바일 터치: 두 손가락 = 확대·축소+이동, 한 손가락(도로 점 밖) = 이동 ───── */
/** pointerId → client 좌표 (touch 만) */
const touches = new Map();
/** { anchor: world, d0, f0, tap, x0, y0 } — 손가락 아래 월드 점을 고정하는 방식 */
let gesture = null;

function worldFromClient(cx, cy) {
  const rect = canvas.getBoundingClientRect();
  return worldFromNdc(
    ((cx - rect.left) / rect.width) * 2 - 1,
    -((cy - rect.top) / rect.height) * 2 + 1
  );
}

function touchCentroid() {
  let x = 0;
  let y = 0;
  for (const p of touches.values()) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(1, touches.size);
  return { x: x / n, y: y / n };
}

function touchDist() {
  const [a, b] = [...touches.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}

function beginGesture(tap = false) {
  const c = touchCentroid();
  gesture = {
    anchor: worldFromClient(c.x, c.y),
    d0: touchDist(),
    f0: frustum,
    tap,
    x0: c.x,
    y0: c.y,
  };
  frustumTarget = frustum;
  zoomPivot = null;
  document.body.classList.add("is-gesture");
}

function updateGesture() {
  if (!gesture || !gesture.anchor) return;
  const c = touchCentroid();
  if (gesture.tap && Math.hypot(c.x - gesture.x0, c.y - gesture.y0) > 8) gesture.tap = false;
  if (touches.size >= 2 && gesture.d0 > 0) {
    const d = touchDist();
    if (d > 0) {
      frustum = frustumTarget = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (gesture.f0 * gesture.d0) / d));
      applyFrustum();
    }
  }
  const w = worldFromClient(c.x, c.y);
  if (!w) return;
  lookAt.x += gesture.anchor.x - w.x;
  lookAt.z += gesture.anchor.z - w.z;
  applyLookAt();
  if (!gesture.tap) dismissCameraHint();
}

function endGesture() {
  gesture = null;
  document.body.classList.remove("is-gesture");
}

const cursors = createCursorController({
  target: canvas,
  getState: () => ({
    hud: hudHover,
    deny: false,
    pan: spaceDown && !drawing,
    panActive: pan.active || gesture != null,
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
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* 합성 이벤트 등 — 캡처 없이 진행 */
    }
    if (touches.size >= 2) {
      // 그리던 획은 취소(커밋 없음) → 핀치로 전환
      if (drawing) {
        drawing = false;
        endStroke();
      }
      beginGesture(false);
      return;
    }
    if (gesture) return;
  }
  if (pan.onPointerDown(e)) {
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 2) dismissCameraHint("pan-right");
    roads.setAttachMarkers([]);
    cursors.refresh();
    return;
  }
  if (e.button !== 0) return;
  // --draw-input: pointer · only draw tool paints roads
  if (activeTool !== "draw") return;
  const p = worldFromEvent(e);
  if (!p) return;
  // R2: first road free; later roads only from a cell point of an existing road.
  startInfo = resolveStrokeStart(p, roads.segments);
  if (!startInfo.start) {
    startInfo = null;
    // 도로 점 밖을 끌면 화면 이동(마우스·터치 공통). 그냥 클릭/탭이면 이유 안내.
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    beginGesture(true);
    return;
  }
  if (economy.count < 1) {
    // R4: 남은 도로가 없으면 그리기 시작 안 함
    pulseDeny("snap");
    showFailToast(copyNoStock());
    startInfo = null;
    return;
  }
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* ignore */
  }
  drawing = true;
  strokeUsed = 0;
  lockedPieces = [];
  pointerVel.x = pointerVel.z = 0;
  strokeGroup = ++groupSeq;
  strokeWasEmpty = roads.segments.length === 0;
  document.body.classList.add("is-drawing");
  start = startInfo.start;
  lastSnapped = null;
  lastPointerWorld = p;
  lastClient = { x: e.clientX, y: e.clientY };
  lastStatus = "ok";
  grid.show(roads.segments.length ? roads.segments[0].start : start, start);
  roads.setAttachMarkers(startInfo.attached ? [start] : []);
  roads.setDots([]);
  cursors.refresh();
});

canvas.addEventListener("pointermove", (e) => {
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture) {
      updateGesture();
      return;
    }
  }
  if (pan.onPointerMove(e)) {
    cursors.refresh();
    return;
  }
  const p = worldFromEvent(e);
  if (!drawing || !start) {
    updateHoverMarker(p);
    cursors.refresh();
    return;
  }
  if (!p) return;
  if (lastPointerWorld) {
    // 이동 방향: 아주 작은 떨림은 무시하고 최근 방향을 부드럽게 유지
    const dx = p.x - lastPointerWorld.x;
    const dz = p.z - lastPointerWorld.z;
    if (Math.hypot(dx, dz) > CELL_L * 0.02) {
      pointerVel.x = pointerVel.x * 0.5 + dx * 0.5;
      pointerVel.z = pointerVel.z * 0.5 + dz * 0.5;
    }
  }
  lastPointerWorld = p;
  lastClient = { x: e.clientX, y: e.clientY };
  updateStrokePreview();
  cursors.refresh();
});

canvas.addEventListener("pointerleave", () => {
  if (!drawing) roads.setAttachMarkers([]);
});

canvas.addEventListener("pointerup", (e) => {
  if (touches.has(e.pointerId)) {
    touches.delete(e.pointerId);
    if (gesture) {
      if (touches.size >= 1) {
        beginGesture(false); // 남은 손가락으로 계속 이동
      } else {
        const wasTap = gesture.tap;
        endGesture();
        if (wasTap) {
          pulseDeny("snap");
          showFailToast(COPY_OFF_ROAD);
        }
      }
      return;
    }
  }
  if (pan.active) {
    pan.onPointerUp(e);
    cursors.refresh();
    return;
  }
  if (!drawing) return;
  drawing = false;
  const p = worldFromEvent(e) || lastPointerWorld;
  if (start && p) {
    const snapped = snapStroke(start, p, strokeSegs(), remainingCells());
    const finalOk = isCommittable(snapped);
    const ruleLimited = limitedByRule(); // 칸을 쓰기 전에 판정
    if (snapped.status === "overlap" || snapped.status === "offGrid") {
      // Red preview already showed — say why, commit nothing.
      pulseDeny("snap");
      showFailToast(snapped.status === "overlap" ? COPY_OVERLAP : COPY_OFF_GRID);
    }
    // 손을 뗐을 때 한꺼번에 짓기: 앞 조각들 + (가능하면) 마지막 조각
    const pieces = lockedPieces.map((q) => ({ start: q.start, end: q.end }));
    if (finalOk && snapped.cells >= 1) pieces.push({ start: snapped.start, end: snapped.end });
    let spent = 0;
    for (const q of pieces) {
      const sn = snapStroke(q.start, q.end, roads.segments);
      if (!isCommittable(sn) || sn.cells < 1) continue;
      const seg = commitStroke(sn.start, sn);
      if (seg) {
        seg.group = strokeGroup;
        spent += seg.cells;
      }
    }
    if (spent > 0) {
      economy.spend(spent);
      saveMap();
    }
    if (finalOk) {
      if (snapped.overLimit) {
        showFailToast(ruleLimited ? COPY_TOO_LONG : copyStockLeft());
        roads.flashOver(snapped.end);
      }
    }
    if (strokeWasEmpty && roads.segments.length > 0) showAfterFirstHint();
    // tooShort (plain click) → quietly ignored.
  }
  endStroke();
  updateHoverMarker(p);
  cursors.refresh();
});

canvas.addEventListener("pointercancel", (e) => {
  if (touches.delete(e.pointerId) && touches.size === 0) endGesture();
  pan.cancel();
  drawing = false;
  endStroke();
  cursors.refresh();
});

function endStroke() {
  start = null;
  startInfo = null;
  lastSnapped = null;
  lastPointerWorld = null;
  lastStatus = "ok";
  roads.clearPreview();
  lockedPieces = [];
  strokeUsed = 0;
  roads.setLockedPreview([]);
  roads.setAttachMarkers([]);
  roads.setDots([]);
  grid.hide();
  if (countEl) countEl.hidden = true;
  document.body.classList.remove("is-drawing");
}

/** Recompute preview from start + last pointer (+ Shift lock). */
function updateStrokePreview() {
  if (!drawing || !start || !lastPointerWorld) return;
  // 방향을 바꿨으면 앞 조각을 확정하고 꺾인 지점부터 이어 그린다 (여러 번 가능)
  // 꺾인 길을 따라 되돌아오면 앞 조각을 다시 풀어 준다 (여러 번 가능)
  for (let guard = 0; guard < MAX_CELLS && tryUnbend(); guard++);
  for (let guard = 0; guard < MAX_CELLS && tryBend(); guard++);
  lastSnapped = snapStroke(start, lastPointerWorld, strokeSegs(), remainingCells());
  const status = lastSnapped.status;
  if (status !== lastStatus) {
    if (status === "overlap") {
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(COPY_OVERLAP);
    } else if (status === "offGrid") {
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(COPY_OFF_GRID);
    } else if (status === "overLimit") {
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(limitedByRule() ? COPY_TOO_LONG : copyStockLeft());
    }
    lastStatus = status;
  }
  if (lastSnapped.length > CELL_L * 0.08) hideEmptyHint();
  roads.setPreview(start, lastSnapped);
  const sn = lastSnapped;
  const bad = sn.status === "overlap" || sn.status === "offGrid" || sn.status === "overLimit";
  const ticks = [];
  if (sn.cells >= 1) {
    for (let k = 0; k <= sn.cells; k++) {
      ticks.push({
        x: sn.start.x + ((sn.end.x - sn.start.x) * k) / sn.cells,
        z: sn.start.z + ((sn.end.z - sn.start.z) * k) / sn.cells,
      });
    }
  }
  // R3: 칸 점은 표시하지 않음 — 스냅 위치(끝 원)만 보인다.
  void ticks;
  roads.setAttachMarkers([startInfo?.attached ? start : null, sn.cells >= 1 ? sn.end : null], {
    denyEnd: bad,
  });
  if (countEl) {
    if (sn.cells >= 1) {
      countEl.textContent =
        strokeUsed + sn.cells + " / " + Math.min(MAX_CELLS, strokeUsed + economy.count);
      countEl.classList.toggle("is-over", sn.overLimit);
      countEl.style.left = lastClient.x + "px";
      countEl.style.top = lastClient.y + "px";
      countEl.hidden = false;
    } else {
      countEl.hidden = true;
    }
  }
}

/** Not drawing: highlight where a stroke would attach. */
function updateHoverMarker(p) {
  if (!p || pan.active || activeTool !== "draw" || !roads.segments.length) {
    roads.setAttachMarkers([]);
    roads.setDots([]);
    return;
  }
  const hit = resolveStrokeStart(p, roads.segments);
  roads.setAttachMarkers(hit.attached ? [hit.start] : []);
}

/** R1 A7 commit flow (dev-b contract; tolerant while dev-b lands). */
function commitStroke(from, snapped, seed = (Math.random() * 4294967296) >>> 0) {
  // R4: 건물·차 배치를 시드 난수로 → 저장된 도시를 다시 열어도 같은 모습으로 복원
  return withSeed(seed, () => {
    const seg = roads.commit(from, snapped);
    if (!seg) return null;
    seg.seed = seed;
    const displaced = placer.displaceAlong ? placer.displaceAlong(seg) || [] : [];
    const carsBefore = cars.cars.length;
    const ret = cars.onRoadAdded(seg, roads);
    const newCars = Array.isArray(ret) ? ret : cars.cars.slice(carsBefore);
    const placed = placer.fillBesideSegment(seg) || [];
    history.pushStroke(seg, placed, newCars, displaced);
    if (!replaying) queueCameraHintAfterStroke();
    return seg;
  });
}

function withSeed(seed, fn) {
  const orig = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

/**
 * 꺾임 판정: 지금 조각이 1칸 이상이고, 포인터가 그 직선에서 0.6칸 넘게 옆으로 벗어나
 * 다른 방향(되돌아가기 제외)으로 1칸 이상 갈 수 있으면 지금 조각을 확정한다.
 */
function tryBend() {
  if (!drawing || !start || !lastPointerWorld) return false;
  const cur = snapStroke(start, lastPointerWorld, strokeSegs(), remainingCells());
  if (cur.cells < 1 || cur.status !== "ok") return false;
  const rest = remainingCells() - cur.cells;
  if (rest < 1) return false;
  const ux = Math.cos(cur.angle);
  const uz = Math.sin(cur.angle);
  const px = lastPointerWorld.x - cur.end.x;
  const pz = lastPointerWorld.z - cur.end.z;
  if (Math.abs(-uz * px + ux * pz) < CELL_L * 0.6) return false;
  const next = snapStroke(cur.end, lastPointerWorld, strokeSegs(), rest);
  if (next.cells < 1) return false;
  const da = Math.abs(Math.atan2(Math.sin(next.angle - cur.angle), Math.cos(next.angle - cur.angle)));
  if (da < 0.1 || da > Math.PI - 0.1) return false;
  // 앞 조각을 잠그고(미리보기로만 표시) 꺾인 지점부터 이어 그린다
  lockedPieces.push({ start: { ...cur.start }, end: { ...cur.end }, cells: cur.cells });
  strokeUsed += cur.cells;
  roads.setLockedPreview(lockedPieces);
  start = { ...cur.end };
  startInfo = { start, attached: true };
  roads.restartPreviewFrom(start, start); // 꺾인 지점에서 새 조각이 자라나듯
  grid.show(roads.segments[0]?.start || lockedPieces[0].start, start);
  return true;
}

/**
 * 되돌아가기: 포인터가 마지막 앞 조각의 선 위(0.5칸 이내)로 돌아와서
 * 꺾인 지점보다 반 칸 이상 안쪽에 있으면, 그 조각을 풀고 그 조각 시작점부터 다시 그린다.
 */
function tryUnbend() {
  if (!drawing || !lockedPieces.length || !lastPointerWorld) return false;
  const L = lockedPieces[lockedPieces.length - 1];
  const dx = L.end.x - L.start.x;
  const dz = L.end.z - L.start.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return false;
  const ux = dx / len;
  const uz = dz / len;
  const px = lastPointerWorld.x - L.start.x;
  const pz = lastPointerWorld.z - L.start.z;
  const along = px * ux + pz * uz;
  const perp = Math.abs(-uz * px + ux * pz);
  // 왔던 길을 '그대로 거꾸로' 따라올 때만 푼다: 선 위에 붙어서(0.5칸 이내),
  // 꺾인 지점보다 0.6칸 넘게 안쪽이고, 실제로 뒤로 움직이는 중일 때.
  // (ㄷ자처럼 모서리를 살짝 질러가는 정도로는 풀리지 않음)
  if (perp > CELL_L * 0.5) return false;
  if (along > len - CELL_L * 0.6) return false;
  if (!(pointerVel.x * ux + pointerVel.z * uz < 0)) return false;
  lockedPieces.pop();
  strokeUsed -= L.cells;
  roads.setLockedPreview(lockedPieces);
  start = { ...L.start };
  startInfo = { start, attached: true };
  roads.restartPreviewFrom(L.start, L.end); // 꺾인 지점에서부터 부드럽게 줄어들도록
  return true;
}

/** 되돌리기/다시 실행: 같은 드래그로 만든 조각들은 한 번에. */
function stepHistory(op) {
  if (history.busy) return; // 애니메이션 중 연타는 무시 (스택 계산이 어긋나지 않게)
  const stack = op === "undo" ? history.undoStack : history.redoStack;
  if (!stack.length) return;
  const g = stack[stack.length - 1].seg?.group;
  let n = 1;
  if (g) {
    n = 0;
    for (let i = stack.length - 1; i >= 0 && stack[i].seg?.group === g; i--) n++;
  }
  if (op === "redo") {
    // 다시 실행할 칸이 모자라면 아무것도 하지 않음
    let need = 0;
    for (let i = 0; i < n; i++) need += stack[stack.length - 1 - i].seg?.cells || 0;
    if (!economy.canSpend(need)) {
      showFailToast(`되돌리려면 도로 ${need}칸이 필요해요`);
      return;
    }
  }
  for (let i = 0; i < n; i++) (op === "undo" ? history.undo() : history.redo());
}

/** R4: 지금 도시(되돌리기 스택 순서 = 그린 순서)를 저장. */
function saveMap() {
  if (replaying) return;
  try {
    const strokes = history.undoStack
      .filter((e) => e.seg)
      .map(({ seg }) => [
        +seg.start.x.toFixed(4),
        +seg.start.z.toFixed(4),
        +seg.end.x.toFixed(4),
        +seg.end.z.toFixed(4),
        seg.seed >>> 0,
        seg.group || 0,
      ]);
    localStorage.setItem(MAP_KEY, JSON.stringify({ v: 1, strokes }));
  } catch {
    /* ignore */
  }
}

/** 저장된 도시를 같은 순서·같은 시드로 다시 그린다. 복원했으면 true. */
function restoreMap() {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(MAP_KEY) || "null");
  } catch {
    data = null;
  }
  if (!data || !Array.isArray(data.strokes) || data.strokes.length === 0) return false;
  replaying = true;
  try {
    for (const [sx, sz, ex, ez, seed, group] of data.strokes) {
      const snapped = snapStroke({ x: sx, z: sz }, { x: ex, z: ez }, roads.segments);
      if (!isCommittable(snapped)) continue;
      const sg = commitStroke(snapped.start, snapped, seed >>> 0);
      if (sg && group) sg.group = group;
    }
  } catch (err) {
    console.error("[restore]", err);
  } finally {
    replaying = false;
  }
  if (!roads.segments.length) return false;
  // 복원한 도시 가운데로 카메라 이동
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const sg of roads.segments) {
    for (const q of [sg.start, sg.end]) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z);
    }
  }
  lookAt.x = (minX + maxX) / 2;
  lookAt.z = (minZ + maxZ) / 2;
  applyLookAt();
  hideEmptyHint();
  return true;
}

/** Design B: empty-map + first-run camera hints (queue max 1). */
function wireHints() {
  if (emptyHint) {
    emptyHint.textContent = copy.emptyHint;
    emptyHint.hidden = true;
    emptyHint.classList.remove("is-in", "is-out");
  }
  if (cameraHint) {
    cameraHint.textContent = IS_COARSE ? COPY_CAMERA_TOUCH : copy.cameraHint;
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-in", "is-out");
  }
}

function showEmptyHint() {
  if (!emptyHint) return;
  hideCameraHint(true);
  emptyHint.textContent = copy.emptyHint;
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

let afterFirstTimer = 0;
let cameraHintDelay = 0;
/** After the very first road: one-time hint (~3s) about continuing from road points. */
function showAfterFirstHint() {
  if (!emptyHint) return;
  cameraHintDelay = 3400;
  setTimeout(() => {
    if (roads.segments.length < 1) return;
    emptyHint.textContent = COPY_AFTER_FIRST;
    emptyHint.hidden = false;
    emptyHint.classList.remove("is-out");
    void emptyHint.offsetWidth;
    emptyHint.classList.add("is-in");
    clearTimeout(afterFirstTimer);
    afterFirstTimer = setTimeout(hideEmptyHint, 3000);
  }, motion.emptyHintOutMs + 60);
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
  }, motion.emptyHintOutMs + 60 + cameraHintDelay);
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

/**
 * Deny edge pulse (R1: --color-deny via styles.css).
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

/** R1 A5: one-line fail reason, auto-hides after ~1.5s. */
function showFailToast(text) {
  if (!toastEl || !text) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastEl.textContent = text;
  toastEl.hidden = false;
  toastEl.classList.remove("is-in");
  void toastEl.offsetWidth;
  toastEl.classList.add("is-in");
  toastTimer = setTimeout(hideFailToast, TOAST_MS);
}

function hideFailToast() {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.classList.remove("is-in");
  clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    if (!toastEl.classList.contains("is-in")) toastEl.hidden = true;
  }, TOAST_OUT_MS);
}

function dismissToast() {
  toastUntil = 0;
  if (denyFlash) {
    denyFlash.classList.remove("is-pulse", "is-snap-deny");
  }
  if (toastEl) {
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    toastEl.hidden = true;
    toastEl.classList.remove("is-in");
  }
}

function setActiveTool(tool) {
  activeTool = tool;
  cursors.refresh();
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
      stepHistory("undo");
    } else if ((key === "z" && e.shiftKey) || (mod && key === "y")) {
      e.preventDefault();
      stepHistory("redo");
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
  economy.update(dt);
  // Undo can empty the map under a lingering hover marker.
  if (!drawing && roads.segments.length === 0) roads.setAttachMarkers([]);
  roads.update(dt);
  grid.update(dt);
  cars.update(dt, roads);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
