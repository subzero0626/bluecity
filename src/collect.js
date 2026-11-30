import { state } from "./state.js";

export const UNLOCKABLES = [
  { kind: "bench", label: "벤치", radius: 6, color: "#c9844a", wood: "#8a5a32" },
  { kind: "plaza", label: "광장", radius: 14, color: "#e4c48a", accent: "#f4e2bc" },
  { kind: "lake", label: "호수", radius: 13, color: "#4eb6c8", accent: "#d8f4f8" },
  { kind: "statue", label: "조형물", radius: 6, drawScale: 2.6, color: "#d9d3c7", accent: "#8d8a84" },
  {
    kind: "waterfall",
    label: "폭포",
    radius: 12,
    drawScale: 1.8,
    color: "#3aa8b8",
    rock: "#8d7562",
    foam: "#e7fbff",
    pool: "#2f8f9e",
  },
  {
    kind: "bridge",
    label: "현수교",
    radius: 12,
    drawScale: 3.6,
    color: "#c4b8a5",
    tower: "#8d8a84",
    cable: "#5c6570",
  },
  { kind: "tunnel", label: "터널", radius: 11, color: "#8d7562", mouth: "#2c3338", rim: "#d9d3c7" },
  { kind: "overpass", label: "고가도로", radius: 13, color: "#9aa3ad", pillar: "#6e6256", edge: "#d9d3c7" },
  { kind: "lookout", label: "전망대", radius: 8, color: "#c4b8a5", deck: "#e07a5f", cap: "#8d8a84" },
  { kind: "fair", label: "놀이공원", radius: 12, color: "#e07a5f", cabin: "#ffd166", base: "#6e6256" },
  { kind: "hall", label: "대형 시설", radius: 22, color: "#d7c4a3", roof: "#c4564a", base: "#8d7562" },
];

export function offerChoices(roadStrokes, ownedKinds = []) {
  const owned = new Set(ownedKinds);
  const locked = UNLOCKABLES.filter((spec) => !owned.has(spec.kind));
  if (roadStrokes < 3 || roadStrokes % 3 !== 0 || locked.length === 0) {
    return [];
  }
  const count = Math.min(3, locked.length);
  const start = roadStrokes % locked.length;
  const choices = [];
  for (let i = 0; i < count; i += 1) {
    choices.push(locked[(start + i) % locked.length]);
  }
  return choices;
}

export function dismissOffer() {
  state.offeredAtStroke = state.roadStrokes;
}

export function acceptOffer(kind) {
  const spec = UNLOCKABLES.find((item) => item.kind === kind);
  if (!spec) {
    return { ok: false, reason: "unknown_kind" };
  }
  if (!state.ownedKinds.includes(kind)) {
    state.ownedKinds.push(kind);
  }
  state.offeredAtStroke = state.roadStrokes;
  return { ok: true, kind };
}
