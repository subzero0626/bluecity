/**
 * Shortcut gate (design-tokens):
 * --shortcut-ime-block · --shortcut-when: map-no-text-focus
 * --pointer-blur-clears-space · --shortcut-key-repeat: ignore
 */

/**
 * True when focus is a text field (map keys must not fire).
 * HUD buttons / canvas are allowed.
 */
export function isTextFocus(el = document.activeElement) {
  if (!el || el === document.body || el === document.documentElement) {
    return false;
  }
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * @param {object} opts
 * @param {() => void} [opts.onClearSpace] — blur / hide → clear Space pan modifier
 */
export function createShortcutGate({ onClearSpace } = {}) {
  let composing = false;

  function clearSpace() {
    if (typeof onClearSpace === "function") onClearSpace();
  }

  function allows(e) {
    // --shortcut-ime-block: compositionstart…end (+ isComposing)
    if (composing || (e && e.isComposing)) return false;
    // --shortcut-when: map-no-text-focus
    if (isTextFocus(document.activeElement)) return false;
    if (e && e.target && isTextFocus(e.target)) return false;
    return true;
  }

  /** --shortcut-key-repeat: ignore */
  function isRepeat(e) {
    return !!(e && e.repeat);
  }

  function onCompositionStart() {
    composing = true;
    clearSpace();
  }

  function onCompositionEnd() {
    composing = false;
  }

  function onBlur() {
    // --pointer-blur-clears-space
    clearSpace();
  }

  function onVisibility() {
    if (document.hidden) clearSpace();
  }

  function attach() {
    document.addEventListener("compositionstart", onCompositionStart, true);
    document.addEventListener("compositionend", onCompositionEnd, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
  }

  function detach() {
    document.removeEventListener("compositionstart", onCompositionStart, true);
    document.removeEventListener("compositionend", onCompositionEnd, true);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  return {
    allows,
    isRepeat,
    clearSpace,
    attach,
    detach,
    get composing() {
      return composing;
    },
  };
}
