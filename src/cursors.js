/**
 * Cursor priority (design-tokens): hud > deny > pan-modifier > tool.
 * CSS vars: --cursor-draw|pan|deny|hud|…
 */

/**
 * @param {object} opts
 * @param {HTMLElement} opts.target — usually #game canvas
 * @param {() => {
 *   hud: boolean,
 *   deny: boolean,
 *   pan: boolean,
 *   panActive: boolean,
 *   drawing: boolean,
 *   tool?: "draw" | "erase" | "select",
 * }} opts.getState
 */
export function createCursorController({ target, getState }) {
  let denyUntil = 0;

  function pulseDeny(ms = 180) {
    denyUntil = performance.now() + ms;
    refresh();
    setTimeout(refresh, ms + 16);
  }

  function refresh() {
    if (!target) return;
    const s = getState();
    const deny = s.deny || performance.now() < denyUntil;
    let cursor = "var(--cursor-draw)";
    if (s.hud) cursor = "var(--cursor-hud)";
    else if (deny) cursor = "var(--cursor-deny)";
    else if (s.panActive) cursor = "var(--cursor-pan-active)";
    else if (s.pan) cursor = "var(--cursor-pan)";
    else if (s.drawing) cursor = "var(--cursor-draw-active)";
    else if (s.tool === "erase") cursor = "var(--cursor-erase)";
    else if (s.tool === "select") cursor = "var(--cursor-select)";
    else cursor = "var(--cursor-draw)";
    target.style.cursor = cursor;
  }

  return { refresh, pulseDeny };
}
