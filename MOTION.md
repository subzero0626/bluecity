# Motion sources

Project tokens (authoritative timings):
`docs/design-tokens.md` — `--motion-road-preview` 140ms, `--motion-snap-attach` 200ms,
`--motion-button` 90ms / `--motion-button-release` 120ms,
`--motion-hud-hover` 100ms / `--motion-hud-select` 120ms,
`--motion-ease: cubic-bezier(0.22, 0.9, 0.3, 1)`.
HUD micro-interaction section (Design B): corner button + optional tools ≤3.

Design board notes (read-only):
`/cursor/stores/.../docs/boards/design.md` — Design B motion + HUD micro 시안.

Free external references (feel only — no vendored runtime code):

1. [easings.net](https://easings.net/) — MIT
2. [Material 3 Motion](https://m3.material.io/styles/motion/overview) — Google
3. [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion) — referenced on design board
4. [cubic-bezier.com](https://cubic-bezier.com/) — curve inspection
5. [motion.dev docs](https://motion.dev/docs) — referenced on design board

Implementation: `src/motion.js` (`damp`, `easeOutToken`). No bounce/elastic/glow.
