import * as THREE from "three";
import { BUILDING_TIERS, PASTELS, fitDriveway, makeBuilding } from "./buildings.js";
import { CarSystem } from "./cars.js";
import { mapMat } from "./materials.js";
import { RoadNetwork } from "./roads.js";
import { CELL_L, ROAD_WIDTH, tokens } from "./tokens.js";
import { orderBg } from "./z-order.js";
import { setupSoftShadows } from "./shadows.js";

/**
 * 1단계 건물 6종만으로 꾸민 시안 마을.
 * 도로·차는 게임 코드 그대로, 집만 손으로(규칙대로) 길가에 배치한다.
 */
const canvas = document.getElementById("c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);
scene.add(new THREE.AmbientLight(0xffffff, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 0.22);
sun.position.set(8, 16, 6);
scene.add(sun);
const updateShadows = setupSoftShadows(renderer, scene, sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mapMat(tokens.ground));
ground.rotation.x = -Math.PI / 2;
scene.add(orderBg(ground));

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
const camDir = new THREE.Vector3(14, 17, 14).normalize();
const center = new THREE.Vector3(0, 0, 0);
let zoom = 1.2;

const roads = new RoadNetwork(scene);
const cars = new CarSystem(scene);
const houses = new THREE.Group();
scene.add(houses);

/* ── 도로 배치 (칸 단위) ── */
const C = CELL_L;
const ROADS = [
  [[-6, 0], [6, 0]], // 큰길
  [[0, -5], [0, 5]], // 가로지르는 길
  [[3, 0], [6, -3]], // 45° 갈래길
  [[-6, 0], [-6, -4]], // 왼쪽 고리
  [[-6, -4], [0, -4]],
  [[0, 3], [4, 3]], // 오른쪽 골목
  [[-3, 0], [-3, 3]], // 왼쪽 골목
];
const segs = [];
for (const [[ax, az], [bx, bz]] of ROADS) {
  const start = { x: ax * C, z: az * C };
  const end = { x: bx * C, z: bz * C };
  const diagonal = ax !== bx && az !== bz;
  const cells = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
  const seg = roads.commit(start, { end, diagonal, cells, length: Math.hypot(end.x - start.x, end.z - start.z), status: "ok" });
  if (seg) {
    segs.push(seg);
    cars.onRoadAdded(seg, roads);
  }
}

/* ── 집 배치 ── */
function distToSeg(x, z, s) {
  const dx = s.end.x - s.start.x;
  const dz = s.end.z - s.start.z;
  const t = Math.max(0, Math.min(1, ((x - s.start.x) * dx + (z - s.start.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (s.start.x + dx * t), z - (s.start.z + dz * t));
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function populate(seed) {
  for (const h of [...houses.children]) {
    houses.remove(h);
    h.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  const rnd = seeded(seed);
  const n = BUILDING_TIERS[1].length;
  const placed = [];
  let last = -1;
  let lastColor = -1;
  const colorRnd = seeded(seed * 31 + 1); // 색은 따로 뽑아, 파랑↔파스텔 전환 때 배치가 그대로
  for (const s of segs) {
    const dx = s.end.x - s.start.x;
    const dz = s.end.z - s.start.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const step = len / s.cells;
    for (let i = 0; i < s.cells; i++) {
      const t = (i + 0.5) * step;
      for (const side of [1, -1]) {
        if (rnd() < 0.28) continue; // 빈 터를 섞어 숨 쉴 틈
        let v = Math.floor(rnd() * n);
        if (v === last) v = (v + 1 + Math.floor(rnd() * (n - 1))) % n;
        let color;
        if (pastel) {
          let c = Math.floor(colorRnd() * PASTELS.length);
          if (c === lastColor) c = (c + 1) % PASTELS.length; // 이웃끼리 같은 색 피하기
          lastColor = c;
          color = PASTELS[c];
        }
        const obj = makeBuilding(1, v, color);
        const halfD = obj.userData.halfD;
        const off = ROAD_WIDTH / 2 + C * (0.02 + rnd() * 0.04) + halfD; // 길에서 물러난 정도도 조금씩 다르게
        const tt = t + (rnd() - 0.5) * C * 0.24; // 길 방향으로도 살짝 어긋나게
        const x = s.start.x + ux * tt - uz * off * side;
        const z = s.start.z + uz * tt + ux * off * side;
        const r = obj.userData.radius;
        // 자기 길과의 간격은 off로 이미 정했으니, 다른 길만 겹치지 않는지 본다
        const clearRoads = segs.every((o) => o === s || distToSeg(x, z, o) >= ROAD_WIDTH / 2 + Math.min(r, halfD * 1.25) + C * 0.01);
        const clearHouses = placed.every((p) => Math.hypot(p.x - x, p.z - z) >= (p.r + r) * 0.92);
        if (!clearRoads || !clearHouses) {
          obj.traverse((o) => {
            o.geometry?.dispose();
            o.material?.dispose();
          });
          continue;
        }
        obj.position.set(x, 0, z);
        // 긴 쪽이 길을 따라가게, 좌우는 가끔 뒤집어 같은 모양도 달라 보이게
        obj.rotation.y = -Math.atan2(dz, dx) + (rnd() < 0.5 ? 0 : Math.PI);
        houses.add(obj);
        fitDriveway(obj, segs);
        placed.push({ x, z, r });
        last = v;
      }
    }
  }
}
let seed = 7;
let pastel = new URLSearchParams(location.search).has("pastel");
populate(seed);
document.getElementById("again").onclick = () => populate(++seed);
const colorBtn = document.getElementById("color");
const syncColorBtn = () => {
  colorBtn.textContent = pastel ? "색: 파스텔" : "색: 파랑";
  colorBtn.classList.toggle("on", pastel);
};
syncColorBtn();
colorBtn.onclick = () => {
  pastel = !pastel;
  syncColorBtn();
  populate(seed);
};

/* ── 카메라 ── */
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  const halfH = C * 4.6 * zoom;
  const halfW = halfH * (w / h);
  Object.assign(camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
  camera.position.copy(center).addScaledVector(camDir, 200);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  roads.setPixelScale((2 * halfH) / Math.max(1, h));
}
addEventListener("resize", resize);
addEventListener(
  "wheel",
  (e) => {
    zoom = Math.min(2.5, Math.max(0.25, zoom * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
    resize();
  },
  { passive: true }
);
let drag = null;
canvas.addEventListener("pointerdown", (e) => (drag = { x: e.clientX, y: e.clientY }));
addEventListener("pointerup", () => (drag = null));
addEventListener("pointermove", (e) => {
  if (!drag) return;
  const k = (camera.top - camera.bottom) / innerHeight;
  const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  center.addScaledVector(camRight, -(e.clientX - drag.x) * k).addScaledVector(camUp, (e.clientY - drag.y) * k);
  drag = { x: e.clientX, y: e.clientY };
  resize();
});
window.townView = (z) => {
  zoom = z;
  resize();
};
resize();

let last = performance.now();
let carsPaused = false;
/** 테스트용: 차를 멈추고 n번째 차 근처로 화면을 옮긴다. */
window.townCar = (n = 0, z = 0.03) => {
  carsPaused = true;
  const c = cars.cars[n % cars.cars.length];
  if (!c) return null;
  center.set(c.mesh.position.x, 0, c.mesh.position.z);
  zoom = z;
  resize();
  return cars.cars.length;
};
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  roads.update(dt);
  if (!carsPaused) cars.update(dt, roads);
  updateShadows(center.x, center.z, camera.right, camera.top);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
