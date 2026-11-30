/**
 * Short snappy easing helpers.
 * Timing values come from docs/design-tokens.md.
 * Curve shape aligned with cubic-bezier(0.22, 0.9, 0.3, 1)
 * and free public easing references (see MOTION.md / 개발 게시판).
 */

/** prefers-reduced-motion: reduce — design B substitution table. */
export function prefersReducedMotion() {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Cap duration for a11y: off→0, else min(ms, 80) when reduced. */
export function motionMs(ms, { off = false } = {}) {
  if (!prefersReducedMotion()) return ms;
  if (off) return 0;
  return Math.min(ms, 80);
}

/** Approx. cubic-bezier(0.22, 0.9, 0.3, 1) — strong ease-out, no bounce. */
export function easeOutToken(t) {
  const u = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - u, 2.7);
}

/**
 * Approx. --motion-ease-chewy cubic-bezier(0.34, 1.35, 0.64, 1).
 * Short place pops only — not for snap-deny.
 */
export function easeChewy(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, t));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}

/** Scale keyframes from → peak → 1 (peak ~55% of duration). */
export function placeScale(u, from, peak, to = 1) {
  const t = Math.min(1, Math.max(0, u));
  if (t < 0.55) {
    const k = easeChewy(t / 0.55);
    return from + (peak - from) * Math.min(1, Math.max(0, k));
  }
  const k = easeOutToken((t - 0.55) / 0.45);
  return peak + (to - peak) * k;
}

/** Frame damp toward target; halfLifeMs ≈ time to close most of the gap. */
export function damp(current, target, halfLifeMs, dt) {
  if (halfLifeMs <= 0) return target;
  const k = 1 - Math.exp((-dt * 1000 * Math.LN2) / halfLifeMs);
  return current + (target - current) * k;
}

export function dampAngle(current, target, halfLifeMs, dt) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return current + d * (1 - Math.exp((-dt * 1000 * Math.LN2) / halfLifeMs));
}
