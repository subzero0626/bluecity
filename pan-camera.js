/**
 * Right / middle button pan + short coast inertia + look-at clamp.
 * Kept out of road snap-attach / preview damp (Dev A #31).
 * No overshoot / bounce — exponential velocity decay only.
 * Token --pan-inertia false is ignored: #32 coast stays.
 * Velocity follows *clamped* look-at delta so flick cannot arm past bounds.
 */

export const PAN_INERTIA_HALFLIFE_MS = 140;
export const PAN_STOP_SPEED = 0.08;
/** R1 A6: out-of-bounds look-at eases back (no teleport) when idle. */
export const PAN_CLAMP_HALFLIFE_MS = 160;

/**
 * @param {object} opts
 * @param {(e: PointerEvent) => { x: number, z: number } | null} opts.worldFromEvent
 * @param {(dx: number, dz: number) => void} opts.translateXZ
 * @param {() => { minX: number, maxX: number, minZ: number, maxZ: number } | null} [opts.getBounds]
 * @param {() => { x: number, z: number }} [opts.getLookAt]
 * @param {(x: number, z: number) => void} [opts.setLookAt]
 */
export function createPanController({
  worldFromEvent,
  translateXZ,
  getBounds,
  getLookAt,
  setLookAt,
  /** Space held + LMB → pan (cursor-space-hides-draw). */
  spaceHeld,
  /** R1 A6: true while a road stroke is being drawn → no clamp, no coast. */
  isSuspended,
}) {
  let panning = false;
  let last = null;
  let vx = 0;
  let vz = 0;
  let lastT = 0;

  function isPanButton(button) {
    return button === 1 || button === 2;
  }

  function isSpacePan(e) {
    return e.button === 0 && typeof spaceHeld === "function" && spaceHeld();
  }

  function clampLookAt() {
    if (!getBounds || !getLookAt || !setLookAt) return false;
    const b = getBounds();
    if (!b) return false;
    const p = getLookAt();
    const x = Math.min(b.maxX, Math.max(b.minX, p.x));
    const z = Math.min(b.maxZ, Math.max(b.minZ, p.z));
    if (x === p.x && z === p.z) return false;
    setLookAt(x, z);
    if (x !== p.x) vx = 0;
    if (z !== p.z) vz = 0;
    return true;
  }

  /** Idle clamp: damp toward the bounds instead of snapping. */
  function softClampLookAt(dt) {
    if (!getBounds || !getLookAt || !setLookAt) return;
    const b = getBounds();
    if (!b) return;
    const p = getLookAt();
    const x = Math.min(b.maxX, Math.max(b.minX, p.x));
    const z = Math.min(b.maxZ, Math.max(b.minZ, p.z));
    if (Math.abs(x - p.x) < 1e-4 && Math.abs(z - p.z) < 1e-4) {
      if (x !== p.x || z !== p.z) setLookAt(x, z);
      return;
    }
    const k = 1 - Math.exp((-dt * 1000 * Math.LN2) / PAN_CLAMP_HALFLIFE_MS);
    setLookAt(p.x + (x - p.x) * k, p.z + (z - p.z) * k);
    if (x !== p.x) vx = 0;
    if (z !== p.z) vz = 0;
  }

  function onPointerDown(e) {
    if (!isPanButton(e.button) && !isSpacePan(e)) return false;
    e.preventDefault();
    const p = worldFromEvent(e);
    if (!p) return false;
    panning = true;
    last = p;
    lastT = performance.now();
    vx = 0;
    vz = 0;
    return true;
  }

  function onPointerMove(e) {
    if (!panning || !last) return false;
    const p = worldFromEvent(e);
    if (!p) return false;
    const now = performance.now();
    const dt = Math.max(0.001, (now - lastT) / 1000);
    const dx = p.x - last.x;
    const dz = p.z - last.z;
    const before = getLookAt ? getLookAt() : null;
    translateXZ(-dx, -dz);
    clampLookAt();
    if (before && getLookAt) {
      const after = getLookAt();
      vx = (after.x - before.x) / dt;
      vz = (after.z - before.z) / dt;
    } else {
      vx = -dx / dt;
      vz = -dz / dt;
    }
    // Re-sample after camera move so next delta is stable.
    last = worldFromEvent(e) || { x: p.x - dx, z: p.z - dz };
    lastT = now;
    return true;
  }

  function onPointerUp() {
    if (!panning) return false;
    panning = false;
    last = null;
    return true;
  }

  function cancel() {
    panning = false;
    last = null;
    vx = 0;
    vz = 0;
  }

  function update(dt) {
    // R1 A6: drawing → camera never moves by itself.
    if (typeof isSuspended === "function" && isSuspended()) {
      vx = 0;
      vz = 0;
      return;
    }
    // Active pan: hard clamp (user is steering). Idle: ease back in.
    if (panning) {
      clampLookAt();
      return;
    }
    softClampLookAt(dt);
    const speed = Math.hypot(vx, vz);
    if (speed < PAN_STOP_SPEED) {
      vx = 0;
      vz = 0;
      return;
    }
    translateXZ(vx * dt, vz * dt);
    softClampLookAt(dt);
    const k = Math.exp((-dt * 1000 * Math.LN2) / PAN_INERTIA_HALFLIFE_MS);
    vx *= k;
    vz *= k;
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    cancel,
    update,
    get active() {
      return panning;
    },
  };
}
