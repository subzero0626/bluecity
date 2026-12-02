import * as THREE from "three";
import * as T from "./tokens.js";

/**
 * Drag-only grid: cell lines + cell points around the stroke start, aligned to
 * the road lattice. Fades in on stroke start, out on end.
 * Colors/opacity: tokens.gridDot, tokens.gridLine ({color, opacity} or hex), T.gridFadeMs.
 */
const L = T.CELL_L;
const HALF_CELLS = 16;
const Y = 0.012;

function readToken(v, fallbackColor, fallbackOpacity) {
  if (typeof v === "number") return { color: v, opacity: fallbackOpacity };
  if (v && typeof v === "object") {
    return {
      color: v.color ?? v.hex ?? fallbackColor,
      opacity: v.opacity ?? v.alpha ?? fallbackOpacity,
    };
  }
  return { color: fallbackColor, opacity: fallbackOpacity };
}

export class GridOverlay {
  constructor(scene) {
    const accent = T.tokens.accent;
    const gs = T.gridStyle || {};
    const dot = readToken(T.tokens.gridDot ?? T.gridDot, T.tokens.snapDot ?? accent, gs.dotOpacity ?? 0.6);
    const line = readToken(T.tokens.gridLine ?? T.gridLine, accent, gs.lineOpacity ?? 0.2);
    line.opacity = Math.max(line.opacity, 0.85); // 정점 색으로 이미 연하게 섞으므로 재질 투명도는 높게
    this.fadeMs = T.gridFadeMs ?? T.motion?.gridFadeMs ?? 180;
    this.dotOpacity = dot.opacity;
    this.lineOpacity = line.opacity;
    this.group = new THREE.Group();
    this.group.visible = false;
    const order = T.zWorld?.surface ?? 1;

    // R4: 점 없이 연한 선만. 칸 단위로 잘라 정점 색을 흰색 쪽으로 섞어서
    // 가운데(획 시작점)에서 멀어질수록 자연스럽게 사라지게 한다.
    const n = HALF_CELLS;
    const base = new THREE.Color(line.color);
    const bg = new THREE.Color(T.tokens.bg ?? 0xffffff);
    const pts = [];
    const cols = [];
    const fadeR = n * L * 0.9;
    const tint = (x, z) => {
      const d = Math.min(1, Math.hypot(x, z) / fadeR);
      const k = Math.pow(d, 1.6);
      const c = base.clone().lerp(bg, k);
      cols.push(c.r, c.g, c.b);
    };
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j < n; j++) {
        // 가로선 조각
        pts.push(j * L, 0, i * L, (j + 1) * L, 0, i * L);
        tint(j * L, i * L);
        tint((j + 1) * L, i * L);
        // 세로선 조각
        pts.push(i * L, 0, j * L, i * L, 0, (j + 1) * L);
        tint(i * L, j * L);
        tint(i * L, (j + 1) * L);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    this.lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, this.lineMat);
    lines.position.y = Y;
    lines.renderOrder = order;
    this.group.add(lines);
    // 점(dot)은 사용하지 않음 — 투명도 계산 호환용 더미 재질
    this.dotMat = { opacity: 0 };
    scene.add(this.group);
    this.alpha = 0;
    this.target = 0;
  }

  /** Fade in around `center`, aligned to `origin` lattice. */
  show(origin, center) {
    const o = origin || center;
    this.group.position.set(
      o.x + Math.round((center.x - o.x) / L) * L,
      0,
      o.z + Math.round((center.z - o.z) / L) * L
    );
    this.target = 1;
  }

  hide() {
    this.target = 0;
  }

  update(dt) {
    if (this.alpha === this.target) return;
    const step = this.fadeMs > 0 ? (dt * 1000) / this.fadeMs : 1;
    this.alpha =
      this.target > this.alpha
        ? Math.min(this.target, this.alpha + step)
        : Math.max(this.target, this.alpha - step);
    this.lineMat.opacity = this.lineOpacity * this.alpha;
    this.dotMat.opacity = this.dotOpacity * this.alpha;
    this.group.visible = this.alpha > 0.002;
  }
}
