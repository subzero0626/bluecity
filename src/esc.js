/**
 * Esc order + focus-trap off (design-tokens).
 * --esc-order-with-toast: toast > save-menu > selection > tool
 * --focus-trap: off — no inert / trap overlays.
 */

/**
 * @param {object} opts
 * @param {() => boolean} opts.hasToast
 * @param {() => void} opts.dismissToast
 * @param {() => boolean} opts.hasMenu
 * @param {() => void} opts.closeMenu
 * @param {() => boolean} opts.hasSelection
 * @param {() => void} opts.clearSelection
 * @param {() => string} opts.getTool
 * @param {(tool: string) => void} opts.setTool
 * @param {string} [opts.defaultTool]
 * @param {() => boolean} [opts.allows] — shortcut gate (IME / text-focus)
 */
export function createEscController({
  hasToast,
  dismissToast,
  hasMenu,
  closeMenu,
  hasSelection,
  clearSelection,
  getTool,
  setTool,
  defaultTool = "select",
  allows,
}) {
  function handle(e) {
    if (e.key !== "Escape" && e.code !== "Escape") return false;
    if (typeof allows === "function" && !allows(e)) return false;

    // --esc-bubbles-to-browser: false — consume when we act or when map-focused
    e.preventDefault();
    e.stopPropagation();

    // 1. toast
    if (hasToast()) {
      dismissToast();
      return true;
    }
    // 2. save-menu
    if (hasMenu()) {
      closeMenu();
      return true;
    }
    // 3. selection
    if (hasSelection()) {
      clearSelection();
      return true;
    }
    // 4. tool → default select
    const tool = getTool();
    if (tool !== defaultTool) {
      setTool(defaultTool);
      return true;
    }
    // already default — no-op
    return true;
  }

  function attach() {
    window.addEventListener("keydown", handle, true);
  }

  function detach() {
    window.removeEventListener("keydown", handle, true);
  }

  return { handle, attach, detach };
}
