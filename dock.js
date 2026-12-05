/**
 * 하단 도크 — 큰 원(레벨 게이지) + 항상 떠 있는 궤도 메뉴. (R3: 외관만, 기능 없음)
 *
 * - 기본으로 앞쪽 4개(도로·아이템·상점·테크트리)가 큰 원 위 호에 보인다.
 * - 드래그 / 휠로 궤도를 돌리면 뒤쪽 항목(도감·통계·설정)이 들어온다.
 * - 손을 떼면 가장 가까운 칸에 스냅, 잠시 뒤 기본 4개로 천천히 돌아온다.
 * - 숫자(도로 14칸, 레벨 게이지 35%)는 전부 임시 표시값.
 */

const ICONS = {
  // 수정(지우개)
  edit:
    '<path d="M14.5 5.5l4 4-8.5 8.5H6v-4z"/><path d="M12 8l4 4"/><path d="M10 18h9"/>',
  items:
    '<path d="M5 8h14v11H5z"/><path d="M5 8l2-3h10l2 3"/><path d="M9 12h6"/>',
  shop:
    '<path d="M4 9l1.5-4h13L20 9"/><path d="M4 9c0 1.7 1.3 3 2.7 3s2.6-1.3 2.6-3c0 1.7 1.2 3 2.7 3s2.7-1.3 2.7-3c0 1.7 1.2 3 2.6 3S20 10.7 20 9"/><path d="M6 12v7h12v-7"/><path d="M10 19v-4h4v4"/>',
  tech:
    '<circle cx="12" cy="5" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><circle cx="18" cy="18" r="2"/><path d="M12 7v9M12 11H6v5M12 11h6v5"/>',
  book:
    '<path d="M4 5.5C6 4.5 9 4.5 12 6c3-1.5 6-1.5 8-.5V19c-2-1-5-1-8 .5-3-1.5-6-1.5-8-.5z"/><path d="M12 6v13.5"/>',
  stats: '<path d="M5 19V11M10 19V6M15 19v-5M20 19V9"/><path d="M3 19h19"/>',
  photo:
    '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  goal: '<path d="M6 21V4"/><path d="M6 4h11l-2 3.5 2 3.5H6"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
};

/** 앞쪽 4개가 기본. 순서 = 궤도 위 순서. */
const ITEMS = [
  { id: "edit", label: "수정" },
  { id: "items", label: "아이템" },
  { id: "shop", label: "상점" },
  { id: "tech", label: "테크트리" },
  { id: "book", label: "도감" },
  { id: "goal", label: "마일스톤" },
  { id: "photo", label: "사진" },
  { id: "stats", label: "통계" },
  { id: "settings", label: "설정" },
];

// 큰 원 중심이 화면 아래 가장자리에 있어서 궤도의 아래 반쪽은 화면 밖 = 자연스럽게 숨겨짐.
const STEP = 360 / ITEMS.length; // 9개 → 40°, 한 바퀴에 딱 맞게
const FIRST = -1.5 * STEP; // 앞쪽 4칸: -60° -20° 20° 60°
const VISIBLE = 72; // 이 각도까지는 선명
const FADE_TO = 100; // 화면 가장자리 아래로 들어가며 사라짐
const RETURN_MS = 30000; // 30초 동안 안 건드리면 기본 위치로 천천히 복귀

const dock = document.getElementById("dock");
const orbit = document.getElementById("orbit");
const core = document.getElementById("core");
const labelEl = document.getElementById("orbit-label");
const toastEl = document.getElementById("ui-toast");

if (dock && orbit && core) init();

function init() {
  const fill = core.querySelector(".arc-fill");
  const convArc = core.querySelector(".arc-conv");
  const kindEl = document.getElementById("core-kind"); // 큰 원 밖에 있다

  /** 큰 원 표시 모드: "road" | "bp". 새로고침하면 도로로 돌아온다. */
  let mode = "road";
  /** 돌려서 고른 칸 수 (null = 변환 중 아님). 비가역이므로 묻고 나서 바꾼다. */
  let convPending = null;
  /** 궤도가 2개씩 옆으로 벌어져 "변환하시겠습니까?"를 묻는 중 */
  let askOn = false;
  /** 벌어진 정도(°) — 부드럽게 따라간다 */
  let spread = 0;
  let spreadTarget = 0;

  const els = ITEMS.map((it) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "orb orb-" + it.id;
    b.setAttribute("aria-label", it.label);
    b.dataset.label = it.label;
    if (it.id === "road") {
      b.innerHTML =
        '<svg class="orb-ring" viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle class="ring-track" cx="50" cy="50" r="44"/>' +
        '<circle class="ring-fill" cx="50" cy="50" r="44" pathLength="100"/></svg>' +
        '<span class="orb-count">' + it.count + "</span>" +
        '<span class="orb-unit">칸</span>';
      b.querySelector(".ring-fill").style.strokeDasharray = `${Math.round(it.charge * 100)} 100`;
    } else {
      b.innerHTML =
        '<svg class="orb-icon" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[it.id] + "</svg>";
    }
    orbit.appendChild(b);
    return b;
  });

  /** 변환 확인 패널 (직사각형) — index.html 에 있다 */
  const askPanel = document.getElementById("ask");
  const askNo = document.getElementById("ask-no");
  const askYes = document.getElementById("ask-yes");

  let offset = 0; // 현재 회전(°)
  let target = 0;
  let dragging = null;
  let lastInteract = 0;
  let selected = -1;

  const n = ITEMS.length;
  const span = n * STEP;

  function wrap(a) {
    a = ((a + 180) % 360 + 360) % 360 - 180;
    return a;
  }

  const SPREAD_MAX = 34; // 2개씩 옆으로 벌어지는 각도

  function layout() {
    const r = orbit.clientWidth / 2;
    els.forEach((el, i) => {
      let a = wrap(FIRST + i * STEP + offset);
      // 묻는 중에는 왼쪽 2개는 더 왼쪽, 오른쪽 2개는 더 오른쪽으로 비켜 준다
      if (spread > 0.01) a = wrap(a + (a < 0 ? -spread : spread));
      const ad = Math.abs(a);
      const rad = (a * Math.PI) / 180;
      const x = Math.sin(rad) * r;
      const y = -Math.cos(rad) * r;
      let k = 1;
      if (ad > VISIBLE) k = Math.max(0, 1 - (ad - VISIBLE) / (FADE_TO - VISIBLE));
      const s = 0.7 + 0.3 * k;
      el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${s})`;
      el.style.opacity = String(k);
      el.style.pointerEvents = k > 0.5 ? "auto" : "none";
      el.tabIndex = k > 0.5 ? 0 : -1;
      el.classList.toggle("is-selected", i === selected);
    });
  }

  function snapTarget(v) {
    return Math.round(v / STEP) * STEP;
  }

  let vel = 0; // 궤도 회전 속도(°/s) — 스프링
  let returning = false;
  /** 30초 복귀: 가속했다가 감속하는 ease-in-out 트윈 */
  let ret = null; // { from, to, t0, dur }
  let prevT = performance.now();

  function tick(now) {
    const dt = Math.min(0.05, (now - prevT) / 1000);
    prevT = now;
    if (!dragging && !askOn && !returning && now - lastInteract > RETURN_MS) {
      // 30초 동안 안 건드리면 기본 4개로 천천히 복귀 (선택도 해제)
      const home = Math.round(offset / span) * span;
      if (Math.abs(home - offset) > 0.01 || selected >= 0) {
        target = home;
        selected = -1;
        returning = true;
        vel = 0;
        const dist = Math.abs(home - offset);
        ret = { from: offset, to: home, t0: now, dur: 1400 + dist * 9 };
      }
    }
    if (!dragging && returning && ret) {
      const u = Math.min(1, (now - ret.t0) / ret.dur);
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; // easeInOutCubic
      offset = ret.from + (ret.to - ret.from) * e;
      if (u >= 1) {
        returning = false;
        ret = null;
        offset = target = 0;
        vel = 0;
      }
    } else if (!dragging) {
      // 임계 감쇠 스프링: 스냅은 빠르고 부드럽게
      const w = 13;
      const x = offset - target;
      vel += (-2 * w * vel - w * w * x) * dt;
      offset += vel * dt;
      if (Math.abs(offset - target) < 0.02 && Math.abs(vel) < 0.5) {
        offset = target;
        vel = 0;
        if (returning) {
          returning = false;
          offset = target = 0;
        }
      }
    } else {
      vel = 0;
      returning = false;
      ret = null;
    }
    // 벌어짐은 지수 감쇠로 부드럽게 (튕김 없음 — MOTION.md)
    if (Math.abs(spreadTarget - spread) > 0.01) {
      spread += (spreadTarget - spread) * (1 - Math.exp(-dt * 11));
    } else {
      spread = spreadTarget;
    }
    layout();
    requestAnimationFrame(tick);
  }

  function angleAt(e) {
    const rc = orbit.getBoundingClientRect();
    const cx = rc.left + rc.width / 2;
    const cy = rc.top + rc.height / 2;
    return (Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180) / Math.PI;
  }

  dock.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest(".orb, .core");
    if (!el) return;
    dragging = { a0: angleAt(e), o0: offset, moved: 0, px: 0, x0: e.clientX, y0: e.clientY, id: e.pointerId, el };
    el.setPointerCapture(e.pointerId);
  });

  dock.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    dragging.px = Math.max(dragging.px, Math.hypot(e.clientX - dragging.x0, e.clientY - dragging.y0));
    if (askOn) return; // 묻는 동안에는 궤도를 돌리지 않는다
    if (dragging.el === core) {
      // 도면 모드에서 게이지 부분을 돌리면 0 부터 올라간다 (반 바퀴에 전량)
      if (mode === "bp" && roadState && roadState.count > 0 && dragging.px > 6) {
        const da = wrap(angleAt(e) - dragging.a0);
        const next = Math.max(0, Math.min(roadState.count, Math.round((da / 160) * roadState.count)));
        if (next !== convPending) {
          convPending = next;
          renderCore();
        }
      }
      return; // 궤도 회전은 작은 원에서만
    }
    const da = wrap(angleAt(e) - dragging.a0);
    dragging.moved = Math.max(dragging.moved, Math.abs(da));
    if (dragging.moved > 4 && dragging.px > 6) {
      offset = dragging.o0 + da;
      dock.classList.add("is-rotating");
    }
  });

  function endDrag(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    const wasClick = !dock.classList.contains("is-rotating") && dragging.px <= 10;
    const el = dragging.el;
    dragging = null;
    dock.classList.remove("is-rotating");
    target = snapTarget(offset);
    lastInteract = performance.now();
    returning = false;
    ret = null;
    // 게이지를 돌린 뒤 손을 떼면 궤도가 2개씩 벌어지며 물어본다
    if (el === core && convPending != null && !wasClick) {
      if (convPending > 0) setAsk(true);
      else {
        convPending = null;
        renderCore();
      }
      return;
    }
    if (wasClick && el) activate(el);
  }

  /** 궤도를 벌리고 "변환하시겠습니까?" 를 띄운다 (끄면 되돌린다) */
  let askHideTimer = 0;
  function setAsk(on) {
    askOn = on;
    spreadTarget = on ? SPREAD_MAX : 0;
    if (askPanel) {
      clearTimeout(askHideTimer);
      if (on) {
        askPanel.hidden = false;
        void askPanel.offsetWidth; // 들어오는 전환이 걸리도록
        askPanel.classList.add("is-in");
      } else {
        askPanel.classList.remove("is-in");
        askHideTimer = setTimeout(() => {
          if (!askPanel.classList.contains("is-in")) askPanel.hidden = true;
        }, 200);
      }
    }
    if (!on) convPending = null;
    dock.classList.toggle("is-asking", on);
    lastInteract = performance.now();
    renderCore();
  }
  dock.addEventListener("pointerup", endDrag);
  dock.addEventListener("pointercancel", endDrag);

  // 휠: 도크 영역(궤도 원 범위) 위에서는 궤도만 돌리고 화면 확대는 막는다.
  // 원이 돌아서 커서 밑에서 빠져나가도 같은 영역이면 계속 궤도로 처리.
  let wheelAcc = 0;
  let wheelLockUntil = 0;
  function inDockZone(e) {
    const rc = orbit.getBoundingClientRect();
    const cx = rc.left + rc.width / 2;
    const cy = rc.top + rc.height / 2;
    const orb = els[0]?.offsetWidth || 50;
    const r = rc.width / 2 + orb / 2 + 12;
    return Math.hypot(e.clientX - cx, e.clientY - cy) <= r;
  }
  window.addEventListener(
    "wheel",
    (e) => {
      const now = performance.now();
      if (!inDockZone(e) && now > wheelLockUntil) return;
      e.preventDefault();
      e.stopPropagation();
      wheelLockUntil = now + 250;
      // 마우스 한 칸 = 한 칸, 트랙패드는 누적
      let ticks;
      if (e.deltaMode === 1 || Math.abs(e.deltaY) >= 50) ticks = Math.sign(e.deltaY);
      else {
        wheelAcc += e.deltaY;
        ticks = Math.trunc(wheelAcc / 100);
        wheelAcc -= ticks * 100;
      }
      if (!ticks) return;
      target = snapTarget(target - ticks * STEP);
      lastInteract = now;
      returning = false;
      ret = null;
    },
    { passive: false, capture: true }
  );

  // 키보드: 버튼은 click 으로만 (pointer 경로와 중복 방지)
  dock.addEventListener("click", (e) => {
    if (e.detail !== 0) return; // 마우스·터치 클릭은 pointerup 에서 처리
    const el = e.target.closest(".orb, .core");
    if (el) activate(el);
  });

  function activate(el) {
    lastInteract = performance.now();
    if (el === core) {
      if (askOn) return; // 물어보는 중에는 "아니요 / 네" 로만 답한다
      if (convPending != null) {
        // 아주 조금만 돌리고 뗀 경우(탭으로 처리되는 구간) — 취소로 본다
        convPending = null;
        renderCore();
        return;
      }
      // 도로 ↔ 도면 토글
      mode = mode === "road" ? "bp" : "road";
      renderCore();
      if (roadState) {
        showToast(
          mode === "bp"
            ? roadState.count > 0
              ? `도면 ${roadState.blueprints || 0}장 · 끌어서 도로를 바꿔요`
              : `도면 ${roadState.blueprints || 0}장`
            : roadState.full
              ? `도로 ${roadState.count}칸 · 충전이 가득 찼어요`
              : `도로 ${roadState.count}칸 · 다음 1칸까지 ${fmt(roadState.secToNext)}`
        );
      }
      return;
    }
    const i = els.indexOf(el);
    if (i < 0) return;
    if (ITEMS[i].id === "edit") {
      // 수정 모드 켜기/끄기 (화면 쪽은 main.js 가 처리하고 bc:edit-state 로 알려 줌)
      window.dispatchEvent(new CustomEvent("bc:edit-toggle"));
      return;
    }
    selected = selected === i ? -1 : i;
    // 누른 원은 제자리에서 선택 표시만 (가운데로 돌리지 않음)
  }

  function fmt(sec) {
    const m = Math.floor(sec / 60);
    const r = sec % 60;
    return m > 0 ? `${m}분 ${String(r).padStart(2, "0")}초` : `${r}초`;
  }

  function nearestEquivalent(v, ref) {
    // v 와 같은 위치(span 주기) 중 ref 에 가장 가까운 값
    const k = Math.round((ref - v) / span);
    return v + k * span;
  }

  // hover 라벨 (데스크톱)
  els.forEach((el) => {
    el.addEventListener("pointerenter", () => {
      // 이름 라벨은 띄우지 않음 (사용자 요청)
    });
    el.addEventListener("pointerleave", () => {
      // 묻는 중에는 같은 라벨에 질문이 떠 있으므로 지우지 않는다
      if (!askOn && labelEl) labelEl.classList.remove("is-in");
    });
  });

  let toastTimer = 0;
  function showToast(text) {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastEl.classList.remove("is-in");
    void toastEl.offsetWidth;
    toastEl.classList.add("is-in");
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("is-in");
      setTimeout(() => {
        if (!toastEl.classList.contains("is-in")) toastEl.hidden = true;
      }, 220);
    }, 1400);
  }

  /* ── 큰 원 (ECONOMY.md 1.2) ──
   * 도로 모드: 크게 현재 칸 + 작게 최대 칸.
   * 도면 모드: 크게 보유 장수, 분모 없음.
   * 반원 게이지는 모드와 무관하게 "다음 1칸 충전" — 충전이 하나의 흐름이므로.
   * 숫자 왼쪽 위 아이콘으로 어느 쪽인지 구분한다. */
  const coreNum = core.querySelector(".core-num");
  const coreMax = core.querySelector(".core-max");
  let roadState = null;

  function setNum(v, bump) {
    if (!coreNum) return;
    const next = String(v);
    if (coreNum.textContent === next) return;
    coreNum.textContent = next;
    if (bump) {
      coreNum.classList.remove("is-bump");
      void coreNum.offsetWidth;
      coreNum.classList.add("is-bump");
    }
  }

  function renderCore(extra) {
    if (kindEl) {
      // 그림은 사용자가 준 일러스트(icon-road.png / icon-blueprint.png)
      kindEl.classList.toggle("is-road", mode !== "bp");
      kindEl.classList.toggle("is-bp", mode === "bp");
    }
    core.classList.toggle("mode-bp", mode === "bp");
    core.classList.toggle("is-converting", convPending != null);
    if (!roadState) return;
    const bp = roadState.blueprints || 0;

    if (convPending != null) {
      // 돌리는 중·묻는 중: "고른 칸 / 가지고 있는 도로"
      setNum(convPending, false);
      if (coreMax) {
        coreMax.hidden = false;
        coreMax.textContent = "/ " + roadState.count;
      }
      if (convArc) {
        const frac = roadState.count > 0 ? convPending / roadState.count : 0;
        convArc.style.strokeDasharray = `${(frac * 100).toFixed(1)} 100`;
      }
      core.setAttribute("aria-label", `도로 ${convPending}칸을 도면으로 바꾸기`);
    } else {
      if (convArc) convArc.style.strokeDasharray = "0 100";
      const bumped = !!(extra && (extra.gained || extra.spent || extra.converted));
      setNum(mode === "bp" ? bp : roadState.count, bumped);
      if (coreMax) {
        coreMax.hidden = mode === "bp"; // 도면은 보유 한도가 없다
        coreMax.textContent = "/ " + roadState.cap;
      }
      core.setAttribute(
        "aria-label",
        mode === "bp" ? `도면 ${bp}장` : `도로 ${roadState.count}칸, 최대 ${roadState.cap}칸`
      );
    }
    // 충전 게이지는 도로 모드에서만. 도면 모드에서는 차는 게 보이면 안 된다.
    if (fill) {
      fill.style.strokeDasharray = mode === "road" ? `${(roadState.charge * 100).toFixed(1)} 100` : "0 100";
    }
    core.classList.toggle("is-full", mode === "road" && !!roadState.full);
  }

  askYes?.addEventListener("click", () => {
    const n = convPending;
    setAsk(false);
    if (n > 0) window.dispatchEvent(new CustomEvent("bc:convert", { detail: { cells: n } }));
  });
  askNo?.addEventListener("click", () => setAsk(false));

  window.addEventListener("bc:roads", (e) => {
    roadState = e.detail;
    // 변환이 끝났거나 칸 수가 줄어 대기값이 넘치면 대기를 접는다
    if (convPending != null) {
      if (e.detail.converted) {
        convPending = null;
        if (askOn) setAsk(false);
      } else convPending = Math.min(convPending, roadState.count);
    }
    renderCore(e.detail);
  });

  // 변환 대기 중 Esc = 취소. esc.js 보다 먼저 등록되므로(스크립트 순서) 여기서 먼저 잡는다.
  window.addEventListener(
    "keydown",
    (e) => {
      if (convPending == null && !askOn) return;
      if (e.key !== "Escape" && e.code !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (askOn) setAsk(false);
      else {
        convPending = null;
        renderCore();
      }
    },
    true
  );
  window.addEventListener("bc:toast", (e) => showToast(e.detail?.text || ""));
  const editEl = els[ITEMS.findIndex((it) => it.id === "edit")];
  window.addEventListener("bc:edit-state", (e) => {
    const on = !!e.detail?.on;
    editEl?.classList.toggle("is-active", on);
    editEl?.setAttribute("aria-pressed", on ? "true" : "false");
    if (on) showToast("드래그해서 지울 도로를 고르세요 · Esc로 끝내기");
  });

  window.addEventListener("resize", layout);
  layout();
  renderCore();
  requestAnimationFrame(tick);
}
