/**
 * R4 도로 경제: 시간 충전 + 방치 효율 + 저장.
 *
 * - 접속 중(탭이 보이는 동안): secPerCell 마다 1칸, onlineCap 까지.
 * - 자리를 비운 동안(탭 숨김·창 닫힘): idleEfficiency 비율로 천천히, 최대 idleCap 칸.
 *   돌아오면 한 번에 받고 안내를 띄운다.
 * - 상태는 localStorage 에 저장 (도로 칸, 충전 진행, 마지막 접속 시각).
 *
 * UI 와는 이벤트로만 이야기한다:
 *   window "bc:roads"  { count, charge(0..1), full, secToNext }
 *   window "bc:toast"  { text }
 */
import { BALANCE } from "./balance.js";

const KEY = "bluecity-economy-v1";
const B = BALANCE.road;

// 처음부터 다시: 주소 뒤에 ?reset 을 붙여 열면 저장된 도시·도로 칸을 지운다.
// (창을 닫을 때 다시 저장되므로 localStorage.clear() 만으로는 초기화되지 않음)
try {
  const q = new URLSearchParams(location.search);
  if (q.has("reset")) {
    localStorage.removeItem(KEY);
    localStorage.removeItem("bluecity-map-v1");
    q.delete("reset");
    const rest = q.toString();
    window.history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
} catch {
  /* ignore */
}

export class RoadEconomy {
  constructor() {
    const saved = load();
    /** 남은 도로 칸 */
    this.count = saved ? saved.count : B.startCells;
    /** 다음 1칸까지 진행(0..1) */
    this.charge = saved ? saved.charge : 0;
    this._lastSeen = saved ? saved.lastSeen : Date.now();
    this._hiddenAt = 0;
    this._saveTimer = 0;
    this._emitAcc = 0;

    // 창을 닫아 둔 사이의 방치 보상
    if (saved) this._grantIdle((Date.now() - saved.lastSeen) / 1000);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this._hiddenAt = Date.now();
        this.save();
      } else if (this._hiddenAt) {
        this._grantIdle((Date.now() - this._hiddenAt) / 1000);
        this._hiddenAt = 0;
      }
    });
    window.addEventListener("pagehide", () => this.save());
    this.emit();
  }

  get full() {
    return this.count >= B.onlineCap;
  }

  get secToNext() {
    return this.full ? 0 : Math.ceil((1 - this.charge) * B.secPerCell);
  }

  /** 매 프레임. 탭이 보일 때만 접속 중 충전. */
  update(dt) {
    if (document.hidden) return;
    if (!this.full) {
      this.charge += dt / B.secPerCell;
      while (this.charge >= 1 && !this.full) {
        this.charge -= 1;
        this.count += 1;
        this.emit({ gained: 1 });
      }
      if (this.full) this.charge = 0;
    }
    this._emitAcc += dt;
    if (this._emitAcc > 0.25) {
      this._emitAcc = 0;
      this.emit();
    }
    this._saveTimer += dt;
    if (this._saveTimer > 5) {
      this._saveTimer = 0;
      this.save();
    }
  }

  canSpend(n) {
    return n <= this.count;
  }

  spend(n) {
    this.count = Math.max(0, this.count - n);
    this.save();
    this.emit({ spent: n });
  }

  refund(n) {
    this.count += n;
    this.save();
    this.emit({ gained: n });
  }

  _grantIdle(sec) {
    if (!(sec > 0)) return;
    const cells = (sec * B.idleEfficiency) / B.secPerCell;
    const whole = Math.min(B.idleCap, Math.floor(cells + this.charge));
    this.charge = whole >= B.idleCap ? this.charge : (cells + this.charge) % 1;
    if (whole > 0) {
      this.count += whole;
      if (sec >= B.idleNoticeMinSec) {
        toast(`자리를 비운 사이 도로 ${whole}칸이 쌓였어요`);
      }
    }
    this.save();
    this.emit({ gained: whole });
  }

  save() {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ count: this.count, charge: this.charge, lastSeen: Date.now() })
      );
    } catch {
      /* 저장 공간 부족 등 — 무시 */
    }
  }

  emit(extra = {}) {
    window.dispatchEvent(
      new CustomEvent("bc:roads", {
        detail: {
          count: this.count,
          charge: this.full ? 1 : this.charge,
          full: this.full,
          secToNext: this.secToNext,
          cap: B.onlineCap,
          ...extra,
        },
      })
    );
  }
}

export function toast(text) {
  window.dispatchEvent(new CustomEvent("bc:toast", { detail: { text } }));
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (typeof v.count !== "number" || typeof v.lastSeen !== "number") return null;
    return {
      count: Math.max(0, v.count | 0),
      charge: Math.min(0.999, Math.max(0, +v.charge || 0)),
      // 시계를 되돌린 경우 등: 미래 시각은 지금으로
      lastSeen: Math.min(Date.now(), v.lastSeen),
    };
  } catch {
    return null;
  }
}
