import * as THREE from "three";
import { BUILDING_TIERS, makeBuilding } from "./buildings.js";
import { CELL_L, tokens } from "./tokens.js";
import { setupSoftShadows } from "./shadows.js";

/** 건물 바리에이션 전시: 게임과 같은 카메라 방향·조명. */
const canvas = document.getElementById("c");
const labels = document.getElementById("labels");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);
scene.add(new THREE.AmbientLight(0xffffff, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 0.22);
sun.position.set(8, 16, 6);
scene.add(sun);
const updateShadows = setupSoftShadows(renderer, scene, sun);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
const camDir = new THREE.Vector3(14, 17, 14).normalize();

// 화면 가로 = 월드 (1,0,-1), 화면 안쪽 행 = 월드 (-1,0,-1)
const right = new THREE.Vector3(1, 0, -1).normalize();
const back = new THREE.Vector3(-1, 0, -1).normalize();
const GAP = CELL_L * 1.25;
const ROWS = [
  { title: "1단계 · 소형 6종", tier: 1, from: 0, to: 6 },
  { title: "2단계 · 중형 6종", tier: 2, from: 0, to: 6 },
  { title: "3단계 · 대형 4종", tier: 3, from: 0, to: 4 },
];
const ROW_GAP = [0, 1.55, 2.0]; // 행 사이 간격(GAP 배), 높은 건물일수록 넓게

const items = [];
const tileMat = new THREE.MeshBasicMaterial({ color: tokens.road });
let depth = 0;
ROWS.forEach((row, ri) => {
  depth += ROW_GAP[ri];
  const n = row.to - row.from;
  for (let i = 0; i < n; i++) {
    const idx = row.from + i;
    const pos = right
      .clone()
      .multiplyScalar((i - (n - 1) / 2) * GAP)
      .addScaledVector(back, -depth * GAP);
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(CELL_L * 0.8, CELL_L * 0.8), tileMat);
    tile.rotation.x = -Math.PI / 2;
    tile.position.copy(pos).setY(0.002);
    scene.add(tile);
    const label = document.createElement("div");
    label.className = "lbl";
    labels.appendChild(label);
    const it = { tier: row.tier, idx, pos, obj: null, label };
    place(it);
    items.push(it);
  }
  if (row.title) {
    const t = document.createElement("div");
    t.className = "row";
    t.textContent = row.title;
    labels.appendChild(t);
    row.el = t;
    row.depth = depth;
  }
});

function place(it) {
  if (it.obj) {
    scene.remove(it.obj);
    it.obj.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  it.obj = makeBuilding(it.tier, it.idx);
  it.obj.position.copy(it.pos);
  scene.add(it.obj);
  const def = BUILDING_TIERS[it.tier][it.idx];
  it.label.textContent = `${it.idx + 1}. ${def.name}`;
}

const center = new THREE.Vector3().addScaledVector(back, -(depth / 2 + 0.3) * GAP).setY(CELL_L * 0.4);
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  const halfW = GAP * 3.4 * zoom;
  const halfH = Math.max(halfW * (h / w), GAP * 3.6 * zoom);
  const hw = halfH * (w / h);
  Object.assign(camera, { left: -hw, right: hw, top: halfH, bottom: -halfH });
  camera.position.copy(center).addScaledVector(camDir, 200);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}
addEventListener("resize", () => resize());
// 휠 = 확대·축소, 드래그 = 이동
let zoom = 1;
addEventListener("wheel", (e) => {
  zoom = Math.min(2, Math.max(0.15, zoom * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
  resize();
}, { passive: true });
let drag = null;
canvas.addEventListener("pointerdown", (e) => (drag = { x: e.clientX, y: e.clientY }));
addEventListener("pointerup", () => (drag = null));
addEventListener("pointermove", (e) => {
  if (!drag) return;
  const k = (camera.top - camera.bottom) / innerHeight;
  const dx = (e.clientX - drag.x) * k;
  const dy = (e.clientY - drag.y) * k;
  drag = { x: e.clientX, y: e.clientY };
  const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  center.addScaledVector(camRight, -dx).addScaledVector(camUp, dy);
  resize();
});
/** 콘솔·테스트용: 특정 지점 확대 */
window.galleryItems = items;
window.galleryView = (z, x = center.x, y = center.y, zz = center.z) => {
  zoom = z;
  center.set(x, y, zz);
  resize();
};
resize();

let spin = false;
document.getElementById("spin").onclick = (e) => {
  spin = !spin;
  e.currentTarget.classList.toggle("on", spin);
  if (!spin) for (const it of items) it.obj.rotation.y = 0;
};

const v = new THREE.Vector3();
let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  if (spin) for (const it of items) it.obj.rotation.y += dt * 0.6;
  updateShadows(center.x, center.z, camera.right, camera.top);
  renderer.render(scene, camera);
  for (const it of items) {
    v.copy(it.pos).addScaledVector(back, -CELL_L * 0.42).project(camera);
    it.label.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    it.label.style.top = `${((1 - v.y) / 2) * innerHeight + 6}px`;
  }
  for (const row of ROWS) {
    if (!row.el) continue;
    v.copy(right).multiplyScalar(0).addScaledVector(back, -row.depth * GAP).project(camera);
    row.el.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
