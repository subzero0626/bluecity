/**
 * Right / middle button pan + short coast inertia.
 * Kept out of road snap-attach / preview damp (Dev A #31).
 * No overshoot / bounce — exponential velocity decay only.
 */

export const PAN_INERTIA_HALFLIFE_MS = 140;
export const PAN_STOP_SPEED = 0.08;

/**
 * @param {object} opts
 * @param {(e: PointerEvent) => { x: number, z: number } | null} opts.worldFromEvent
 * @param {(dx: number, dz: number) => void} opts.translateXZ
 */
export function createPanController({ worldFromEvent, translateXZ }) {
  let panning = false;
  let last = null;
  let vx = 0;
  let vz = 0;
  let lastT = 0;

  function isPanButton(button) {
    return button === 1 || button === 2;
  }

  function onPointerDown(e) {
    if (!isPanButton(e.button)) return false;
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
    translateXZ(-dx, -dz);
    vx = -dx / dt;
    vz = -dz / dt;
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
  }

  function update(dt) {
    if (panning) return;
    const speed = Math.hypot(vx, vz);
    if (speed < PAN_STOP_SPEED) {
      vx = 0;
      vz = 0;
      return;
    }
    translateXZ(vx * dt, vz * dt);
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
