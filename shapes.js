import * as THREE from "three";
import { mapMat, propMat } from "./materials.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  SIZE_CAR,
  SIZE_CAR_VS_ROAD,
  SIZE_TREE_CROWN,
  SIZE_TREE_HEIGHT,
  pickBuildingColor,
  tokens,
} from "./tokens.js";
import * as T from "./tokens.js";
import { orderBuilding, orderCar, orderSurface } from "./z-order.js";
import { makeBuilding } from "./buildings.js";
import { castsShadow } from "./shadows.js";

const H = HOUSE_FOOTPRINT;

const TRUNK = T.tokens.trunk ?? T.tokens.tree;
const TREE_ALT = T.tokens.treeAlt ?? T.tokens.tree;

/**
 * House = 1단계 소형 주택 10종 중 하나 (buildings.js).
 * variant: 번호 또는 id, 없으면 무작위. tier: 1~3 (업그레이드용).
 * userData.halfW/halfD = local footprint half extents (x along road, z across).
 */
export function makeHouse(variant, tier = 1) {
  return makeBuilding(tier, variant);
}

/**
 * 나무 2종 (직각 없음, 2026-12-03): 둥근 줄기 + 둥근 수관.
 * kind "box"(→ 공 모양) | "prism"(→ 둥근 원뿔) — 옛 이름 호환. 없으면 무작위.
 */
export function makeTree(kind) {
  const type = kind === "box" || kind === "prism" ? kind : Math.random() < 0.5 ? "box" : "prism";
  return type === "prism" ? makeTreePrism() : makeTreeBox();
}

function smoothMat(color) {
  const m = propMat(color);
  m.flatShading = false;
  return m;
}

/** 둥근 줄기(캡슐). 밑동은 바닥 속에 묻는다. */
function trunkMesh(h, r) {
  const g = new THREE.CapsuleGeometry(r, h, 4, 10);
  g.translate(0, h / 2 - r * 0.5, 0);
  return new THREE.Mesh(g, smoothMat(TRUNK));
}

/** A: 공 모양 수관 */
export function makeTreeBox() {
  const group = new THREE.Group();
  const crown = SIZE_TREE_CROWN;
  const r = crown * 0.62;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - r * 1.6);
  group.add(trunkMesh(trunkH, crown * 0.11));
  const top = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), smoothMat(pickTreeColor()));
  top.position.y = trunkH + r * 0.75;
  group.add(top);
  castsShadow(group);
  group.userData.kind = "tree";
  group.userData.treeKind = "box";
  group.userData.halfW = r;
  group.userData.halfD = r;
  group.userData.radius = r * 1.2;
  return orderBuilding(group);
}

/** B: 둥근 원뿔 수관 (밑 가장자리·꼭대기 모두 둥글게) */
export function makeTreePrism() {
  const group = new THREE.Group();
  const crown = SIZE_TREE_CROWN;
  const R = crown * 0.62;
  const Hc = crown * 1.55;
  const trunkH = Math.max(0.08, SIZE_TREE_HEIGHT - Hc * 0.75);
  group.add(trunkMesh(trunkH, crown * 0.1));
  // 반쪽 옆선(가로 = 반지름, 세로 = 높이)을 돌려 만든다
  const rb = R * 0.35; // 밑 가장자리 둥글기
  const path = new THREE.Path();
  path.moveTo(0, 0);
  path.lineTo(R - rb, 0);
  path.quadraticCurveTo(R, 0, R - rb * 0.35, rb);
  path.lineTo(R * 0.12, Hc - R * 0.18);
  path.quadraticCurveTo(0.0, Hc, 0, Hc);
  const pts = path.getPoints(8);
  const top = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), smoothMat(pickTreeColor()));
  top.position.y = trunkH * 0.8;
  group.add(top);
  castsShadow(group);
  group.userData.kind = "tree";
  group.userData.treeKind = "prism";
  group.userData.halfW = R;
  group.userData.halfD = R;
  group.userData.radius = R * 1.25;
  return orderBuilding(group);
}

/** 바닥에 까는 둥근 사각 면 (직각 없음). */
function roundPatch(w, d, color) {
  const r = Math.min(w, d) * 0.32;
  const a = w / 2;
  const b = d / 2;
  const s = new THREE.Shape();
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b);
  s.quadraticCurveTo(a, -b, a, -b + r);
  s.lineTo(a, b - r);
  s.quadraticCurveTo(a, b, a - r, b);
  s.lineTo(-a + r, b);
  s.quadraticCurveTo(-a, b, -a, b - r);
  s.lineTo(-a, -b + r);
  s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ShapeGeometry(s, 8);
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, mapMat(color));
}

/** Flat park patch (1종) — 둥근 사각. */
export function makePark(size = H * 1.4) {
  const depth = size * (0.7 + Math.random() * 0.4);
  const mesh = roundPatch(size, depth, tokens.park);
  mesh.userData.halfW = size / 2;
  mesh.userData.halfD = depth / 2;
  mesh.position.y = 0.02;
  mesh.userData.kind = "park";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/** Flat water patch (1종) — 둥근 사각. */
export function makeWater(size = H * 1.6) {
  const width = size * (0.8 + Math.random() * 0.4);
  const mesh = roundPatch(width, size * 0.7, tokens.water);
  mesh.userData.halfW = width / 2;
  mesh.userData.halfD = (size * 0.7) / 2;
  mesh.position.y = 0.017;
  mesh.userData.kind = "water";
  mesh.userData.radius = size * 0.55;
  return orderSurface(mesh);
}

/**
 * Mini Metro scale: tiny solid bar — --size-car 0.12L, ≤ SIZE_CAR_VS_ROAD × road width.
 */
export function makeCar(color = tokens.car) {
  const maxByRoad = ROAD_WIDTH * SIZE_CAR_VS_ROAD;
  const size = Math.min(SIZE_CAR, maxByRoad);
  const radius = size * 0.28;
  const cyl = Math.max(0.01, size - 2 * radius);
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, cyl, 4, 10),
    mapMat(color)
  );
  mesh.rotation.z = Math.PI / 2;
  mesh.position.y = radius + 0.05;
  mesh.userData.radius = radius;
  mesh.castShadow = true;
  return orderCar(mesh);
}

export function houseClearRadius() {
  return H * 0.7;
}

/** Crown color: tokens.tree / tokens.treeAlt (fallback tree). */
function pickTreeColor() {
  return Math.random() < 0.5 ? T.tokens.tree : TREE_ALT;
}
