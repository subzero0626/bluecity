import { motion } from "./tokens.js";

/** Set opacity on every mesh under root(s). Opacity-only — no move/rotate. */
export function setOpacity(roots, opacity) {
  const list = Array.isArray(roots) ? roots : [roots];
  for (const root of list) {
    if (!root) continue;
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        m.transparent = true;
        m.opacity = opacity;
        m.depthWrite = opacity >= 0.99;
        m.needsUpdate = true;
      }
    });
  }
}

/**
 * Animate opacity → target over durationMs with motion.easeOut.
 * Resolves when done. Concurrent roots share one timer.
 */
export function fadeOpacity(roots, from, to, durationMs) {
  const list = (Array.isArray(roots) ? roots : [roots]).filter(Boolean);
  setOpacity(list, from);
  const t0 = performance.now();
  const dur = Math.max(1, durationMs);
  return new Promise((resolve) => {
    const step = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      const e = motion.easeOut(u);
      setOpacity(list, from + (to - from) * e);
      if (u < 1) requestAnimationFrame(step);
      else {
        setOpacity(list, to);
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}
