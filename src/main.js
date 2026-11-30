import * as THREE from "three";
import { CarSystem } from "./cars.js";
import { mapMat } from "./materials.js";
import { damp } from "./motion.js";
import { createPanController } from "./pan-camera.js";
import { PropPlacer } from "./props.js";
import { RoadNetwork } from "./roads.js";
import { resolveStrokeStart, snapSegmentWithConnect } from "./snap.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  PAN_CLAMP_MIN_HALF,
  PAN_CLAMP_PAD,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_WHEEL_STEP,
  motion,
  tokens,
} from "./tokens.js";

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

seedStarter();
wireHud();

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

/** Content AABB + pad so flick coast cannot empty the viewport. */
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
    if (!obj.isMesh && !obj.isGroup) return;
    if (obj === props) return;
    if (obj.parent !== props) return;
    any = true;
    minX = Math.min(minX, obj.position.x);
    maxX = Math.max(maxX, obj.position.x);
    minZ = Math.min(minZ, obj.position.z);
    maxZ = Math.max(maxZ, obj.position.z);
  });
  if (!any) {
    const h = PAN_CLAMP_MIN_HALF;
    return { minX: -h, maxX: h, minZ: -h, maxZ: h };
  }
  const pad = PAN_CLAMP_PAD;
  let out = {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
  const halfX = Math.max(PAN_CLAMP_MIN_HALF, (out.maxX - out.minX) / 2);
  const halfZ = Math.max(PAN_CLAMP_MIN_HALF, (out.maxZ - out.minZ) / 2);
  const cx = (out.minX + out.maxX) / 2;
  const cz = (out.minZ + out.maxZ) / 2;
  return {
    minX: cx - halfX,
    maxX: cx + halfX,
    minZ: cz - halfZ,
    maxZ: cz + halfZ,
  };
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
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  const p = worldFromEvent(e);
  if (!p) return;
  const resolved = resolveStrokeStart(p, roads.segments);
  if (!resolved) return;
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
  roads.setPreview(start, lastSnapped);
});

canvas.addEventListener("pointerup", (e) => {
  if (pan.active) {
    pan.onPointerUp(e);
    return;
  }
  if (!drawing) return;
  drawing = false;
  const p = worldFromEvent(e) || (lastSnapped && lastSnapped.end);
  if (start && p) {
    const snapped = snapSegmentWithConnect(start, p, roads.segments);
    const seg = roads.commit(start, snapped);
    if (seg) {
      cars.onRoadAdded(seg, roads);
      placer.fillBesideSegment(seg);
      // Backlog 4: also top up underfilled lots between ribbons.
      placer.densifyNetwork(4);
    }
  }
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

canvas.addEventListener("pointercancel", () => {
  pan.cancel();
  drawing = false;
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

function seedStarter() {
  const seedStart = { x: -CELL_L, z: 0 };
  const seedSnap = {
    end: { x: CELL_L, z: 0 },
    angle: 0,
    length: CELL_L * 2,
    cells: 2,
    diagonal: false,
  };
  const seedSeg = roads.commit(seedStart, seedSnap);
  if (seedSeg) {
    cars.onRoadAdded(seedSeg, roads);
    placer.fillBesideSegment(seedSeg);
    placer.densifyNetwork(6);
  }
}

/** Minimal HUD: corner menu only (Design B micro-motion tokens). */
function wireHud() {
  const btn = document.getElementById("hud-menu");
  if (!btn) return;
  btn.addEventListener("click", () => {
    btn.classList.toggle("is-selected");
  });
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
