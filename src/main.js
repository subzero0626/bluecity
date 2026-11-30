import * as THREE from "three";
import { CarSystem } from "./cars.js";
import { mapMat } from "./materials.js";
import { RoadNetwork } from "./roads.js";
import { makeHouse, makeTree } from "./shapes.js";
import { resolveStrokeStart, snapSegmentWithConnect } from "./snap.js";
import { CAMERA_FRUSTUM, CELL_L, motion, tokens } from "./tokens.js";

const canvas = document.getElementById("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(tokens.bg, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);

const frustum = CAMERA_FRUSTUM;
const camera = new THREE.OrthographicCamera(
  -frustum,
  frustum,
  frustum,
  -frustum,
  0.1,
  200
);
// Closer isometric framing so cells/houses read larger.
camera.position.set(12, 14.5, 12);
camera.lookAt(0, 0, 0);

// Bright ambient so prop blues stay vivid; map surfaces are unlit.
const ambient = new THREE.AmbientLight(0xffffff, 1.0);
const sun = new THREE.DirectionalLight(0xffffff, 0.22);
sun.position.set(8, 16, 6);
scene.add(ambient, sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(120, 120),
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

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  const a = w / h;
  camera.left = -frustum * a;
  camera.right = frustum * a;
  camera.top = frustum;
  camera.bottom = -frustum;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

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
  const house = makeHouse();
  house.position.set(-CELL_L * 2, 0, -CELL_L);
  props.add(house);
  const tree = makeTree();
  tree.position.set(CELL_L * 2.2, 0, CELL_L * 0.6);
  props.add(tree);
}

function maybePlaceProps(seg) {
  if (Math.random() > 0.45) return;
  const side = Math.random() < 0.5 ? 1 : -1;
  const along = 0.35 + Math.random() * 0.3;
  const nx = -Math.sin(seg.angle);
  const nz = Math.cos(seg.angle);
  const x =
    seg.start.x + (seg.end.x - seg.start.x) * along + nx * side * (CELL_L * 0.9);
  const z =
    seg.start.z + (seg.end.z - seg.start.z) * along + nz * side * (CELL_L * 0.9);
  const obj = Math.random() < 0.7 ? makeHouse() : makeTree();
  obj.position.set(x, 0, z);
  obj.rotation.y = -seg.angle + (side < 0 ? Math.PI : 0);
  obj.scale.setScalar(0.85);
  props.add(obj);
  const t0 = performance.now();
  const animate = (now) => {
    const u = Math.min(1, (now - t0) / motion.snapAttachMs);
    const s = 0.85 * (0.88 + 0.12 * motion.easeOut(u));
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
