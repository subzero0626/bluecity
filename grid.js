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
    this.fadeMs = T.gridFadeMs ?? T.motion?.gridFadeMs ?? 180;
    this.dotOpacity = dot.opacity;
    this.lineOpacity = line.opacity;
    this.group = new THREE.Group();
    this.group.visible = false;
    const order = T.zWorld?.surface ?? 1;

    const n = HALF_CELLS;
    const pts = [];
    for (let i = -n; i <= n; i++) {
      pts.push(-n * L, 0, i * L, n * L, 0, i * L);
      pts.push(i * L, 0, -n * L, i * L, 0, n * L);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.lineMat = new THREE.LineBasicMaterial({
      color: line.color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, this.lineMat);
    lines.position.y = Y;
    lines.renderOrder = order;
    this.group.add(lines);

    const count = (2 * n + 1) ** 2;
    this.dotMat = new THREE.MeshBasicMaterial({
      color: dot.color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const dots = new THREE.InstancedMesh(
      new THREE.CircleGeometry(gs.dotRadius ?? L * 0.04, 10),
      this.dotMat,
      count
    );
    const m = new THREE.Matrix4();
    const rot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    let k = 0;
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        m.copy(rot).setPosition(i * L, Y + 0.002, j * L);
        dots.setMatrixAt(k++, m);
      }
    }
    dots.renderOrder = order;
    this.group.add(dots);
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
