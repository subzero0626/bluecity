import * as THREE from "three";
import { CarSystem } from "./cars.js";
import { mapMat } from "./materials.js";
import { RoadNetwork } from "./roads.js";
import { makeHouse, makeTree } from "./shapes.js";
import { resolveStrokeStart, snapSegmentWithConnect } from "./snap.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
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
const camera = new THREE.OrthographicCamera(
  -frustum,
  frustum,
  frustum,
  -frustum,
  0.1,
  200
);
camera.position.set(14, 17, 14);
camera.lookAt(0, 0, 0);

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

seedStarterProps();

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
    // deltaY > 0 → zoom out (larger frustum)
    frustum = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, frustum * (1 + e.deltaY * ZOOM_WHEEL_STEP))
    );
    applyFrustum();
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

canvas.addEventListener("pointerdown", (e) => {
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
  if (!drawing || !start) return;
  const p = worldFromEvent(e);
  if (!p) return;
  lastSnapped = snapSegmentWithConnect(start, p, roads.segments);
  roads.setPreview(start, lastSnapped);
});

canvas.addEventListener("pointerup", (e) => {
  if (!drawing) return;
  drawing = false;
  const p = worldFromEvent(e) || (lastSnapped && lastSnapped.end);
  if (start && p) {
    const snapped = snapSegmentWithConnect(start, p, roads.segments);
    const seg = roads.commit(start, snapped);
    if (seg) {
      cars.onRoadAdded(seg, roads);
      maybePlaceProps(seg);
    }
  }
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

canvas.addEventListener("pointercancel", () => {
  drawing = false;
  start = null;
  lastSnapped = null;
  roads.clearPreview();
});

function seedStarterProps() {
  // Seed road so the starter house sits beside a ribbon, not floating alone.
  const seedStart = { x: -CELL_L, z: 0 };
  const seedSnap = {
    end: { x: CELL_L, z: 0 },
    angle: 0,
    length: CELL_L * 2,
    cells: 2,
    diagonal: false,
  };
  const seedSeg = roads.commit(seedStart, seedSnap);
  if (seedSeg) cars.onRoadAdded(seedSeg, roads);

  const side = ROAD_WIDTH * 0.5 + HOUSE_FOOTPRINT * 0.72;
  const house = makeHouse();
  house.position.set(0, 0, side);
  house.rotation.y = 0;
  props.add(house);

  const tree = makeTree();
  tree.position.set(CELL_L * 0.55, 0, -side);
  props.add(tree);
}

function maybePlaceProps(seg) {
  if (Math.random() > 0.45) return;
  const side = Math.random() < 0.5 ? 1 : -1;
  const along = 0.35 + Math.random() * 0.3;
  const nx = -Math.sin(seg.angle);
  const nz = Math.cos(seg.angle);
  const offset = ROAD_WIDTH * 0.5 + HOUSE_FOOTPRINT * 0.75;
  const x =
    seg.start.x + (seg.end.x - seg.start.x) * along + nx * side * offset;
  const z =
    seg.start.z + (seg.end.z - seg.start.z) * along + nz * side * offset;
  const obj = Math.random() < 0.7 ? makeHouse() : makeTree();
  obj.position.set(x, 0, z);
  obj.rotation.y = -seg.angle + (side < 0 ? Math.PI : 0);
  obj.scale.setScalar(0.92);
  props.add(obj);
  const t0 = performance.now();
  const animate = (now) => {
    const u = Math.min(1, (now - t0) / motion.snapAttachMs);
    const s = 0.92 * (0.88 + 0.12 * motion.easeOut(u));
    obj.scale.setScalar(s);
    if (u < 1) requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  roads.update(dt);
  cars.update(dt, roads);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
