/**
 * R4 도로 경제: 시간 충전 + 방치 효율 + 저장.
 *
 * - 접속 중(탭이 보이는 동안): secPerCell 마다 1칸.
 * - 자리를 비운 동안(탭 숨김·창 닫힘): idleEfficiency 비율로 천천히.
 * - 최대 보유(onlineCap, 20칸)는 충전·방치·환불 모두 공통. 넘치는 만큼은 버린다.
 *
 * 시계 조작 막기 (2026-12-03):
 * - 탭을 숨겼다 돌아온 시간은 컴퓨터 시계가 아니라 performance.now()(되돌리거나 당길 수 없음)로 잰다.
 * - 창을 닫았다 다시 연 시간은 이 페이지를 보내 준 서버의 시각(HTTP Date 헤더)으로 잰다.
 *   마지막 접속 시각도 서버 시각 기준으로 저장하므로, 컴퓨터 시계를 앞으로 돌려도 보상이 늘지 않는다.
 * - 서버 시각을 못 받으면(오프라인 등) 컴퓨터 시계를 쓰되, 시계가 거꾸로 가면 보상 0.
 *   돌아오면 한 번에 받고 안내를 띄운다.
 * - 상태는 localStorage 에 저장 (도로 칸, 충전 진행, 마지막 접속 시각).
 *
 * 도면 (2026-12-05, ECONOMY.md 1장):
 * - 충전은 도로 칸으로만 들어와 상한에서 멈춘다. 초과분은 버려진다(그래야 상한이 실제로 작동한다).
 * - 도면은 플레이어가 수동으로 변환해서만 생기고 보유 한도가 없다.
 * - 역변환(도면 → 도로)은 없다 — 있으면 도면이 무한 저장고가 되어 도로 상한이 무효화된다.
 * - 꽉 찼을 때는 반드시 알려 준다(모르고 손실만 보는 일이 없어야 한다).
 *
 * UI 와는 이벤트로만 이야기한다:
 *   window "bc:roads"   { count, charge(0..1), full, secToNext, cap, blueprints, perCell }
 *   window "bc:convert" { cells }  ← 받는다 (도크의 변환 슬라이더)
 *   window "bc:toast"   { text }
 */
import { BALANCE } from "./balance.js";

const KEY = "bluecity-economy-v1";
const B = BALANCE.road;
const BP = BALANCE.blueprint;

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
    this.count = Math.min(B.onlineCap, saved ? saved.count : B.startCells);
    /** 다음 1칸까지 진행(0..1) */
    this.charge = saved ? saved.charge : 0;
    /** 도면 — 보유 한도 없음 */
    this.blueprints = saved ? saved.blueprints : BP.start;
    /** 꽉 찼다는 안내는 한 번만 (처음 들어올 때 이미 꽉 찼으면 띄우지 않는다) */
    this._fullNoticed = this.count >= B.onlineCap;
    /** 서버 시각을 받기 전엔 마지막 접속 시각을 덮어쓰지 않는다(틀린 시계로 저장 방지) */
    this._lastSeen = saved ? saved.lastSeen : null;
    this._clockReady = false;
    this._hiddenAt = 0;
    this._saveTimer = 0;
    this._emitAcc = 0;

    // 창을 닫아 둔 사이의 방치 보상 — 서버 시각을 받아 온 뒤 계산
    this._ready = syncTrustedClock().then(() => {
      this._clockReady = true;
      if (saved) {
        const sec = (trustedNow() - saved.lastSeen) / 1000;
        this._grantIdle(sec > 0 ? sec : 0);
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this._hiddenAt = performance.now(); // 시계 조작과 무관한 단조 시간
        this.save();
      } else if (this._hiddenAt) {
        this._grantIdle((performance.now() - this._hiddenAt) / 1000);
        this._hiddenAt = 0;
        syncTrustedClock(); // 숨겨 둔 사이 시계를 바꿨을 수 있으니 다시 맞춘다
      }
    });
    window.addEventListener("pagehide", () => this.save());
    // 도크의 변환 슬라이더가 확정하면 들어온다
    window.addEventListener("bc:convert", (e) => this.convert(e.detail?.cells));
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
    this.count = Math.min(B.onlineCap, this.count + n); // 최대 보유 공통
    this.save();
    this.emit({ gained: n });
  }

  /**
   * 수동 변환: 도로 칸 → 도면. 손실 없음(1:1). 역변환은 없다.
   * @returns {number} 실제로 바꾼 도로 칸
   */
  convert(cells) {
    const n = Math.max(0, Math.min(this.count, Math.floor(cells) || 0));
    if (n <= 0) return 0;
    const got = n * BP.perCell;
    this.count -= n;
    this.blueprints += got;
    this._fullNoticed = false; // 자리가 났으니 다시 꽉 차면 또 알려 준다
    this.save();
    this.emit({ converted: n, gained: 0 });
    toast(`도로 ${n}칸을 도면 ${got}장으로 바꿨어요`);
    return n;
  }

  _grantIdle(sec) {
    if (!(sec > 0)) return;
    const cells = (sec * B.idleEfficiency) / B.secPerCell;
    const room = Math.max(0, Math.min(B.idleCap, B.onlineCap - this.count)); // 최대 보유까지만
    const whole = Math.min(room, Math.floor(cells + this.charge));
    if (this.count + whole >= B.onlineCap) this.charge = 0; // 가득 차면 진행도도 0
    else this.charge = (cells + this.charge) % 1;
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
        JSON.stringify({
          count: this.count,
          charge: this.charge,
          blueprints: this.blueprints,
          lastSeen: this._clockReady || this._lastSeen == null ? trustedNow() : this._lastSeen,
        })
      );
    } catch {
      /* 저장 공간 부족 등 — 무시 */
    }
  }

  emit(extra = {}) {
    // 꽉 찼다는 안내는 한 번만. 쓰거나 바꿔서 자리가 나면 다시 켠다.
    if (this.full) {
      if (!this._fullNoticed) {
        this._fullNoticed = true;
        toast("도로 칸이 꽉 찼어요 · 큰 원을 눌러 도면으로 바꿀 수 있어요");
      }
    } else {
      this._fullNoticed = false;
    }
    window.dispatchEvent(
      new CustomEvent("bc:roads", {
        detail: {
          count: this.count,
          charge: this.full ? 1 : this.charge,
          full: this.full,
          secToNext: this.secToNext,
          cap: B.onlineCap,
          blueprints: this.blueprints,
          perCell: BP.perCell,
          ...extra,
        },
      })
    );
  }
}

/* ── 믿을 수 있는 시각 ──
 * 서버 시각 - 컴퓨터 시각 차이(_clockOffset)를 재 두고, trustedNow() = 컴퓨터 시각 + 차이.
 * 페이지가 열려 있는 동안 시계를 바꾸면 차이가 어긋나므로, 탭으로 돌아올 때마다 다시 잰다. */
let _clockOffset = 0;
let _clockTrusted = false;
export function trustedNow() {
  return Date.now() + _clockOffset;
}
async function syncTrustedClock() {
  try {
    const t0 = Date.now();
    const res = await fetch(location.href, { method: "HEAD", cache: "no-store" });
    const t1 = Date.now();
    const d = Date.parse(res.headers.get("date") || "");
    if (Number.isFinite(d)) {
      // Date 헤더는 초 단위 → 왕복 시간의 가운데에 0.5초를 더해 맞춘다
      _clockOffset = d + 500 - (t0 + t1) / 2;
      _clockTrusted = true;
    }
  } catch {
    /* 오프라인 등: 컴퓨터 시계 사용 (_clockOffset 유지) */
  }
  return _clockTrusted;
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
      blueprints: Math.max(0, v.blueprints | 0), // 없던 저장본이면 0
      lastSeen: v.lastSeen,
    };
  } catch {
    return null;
  }
}
