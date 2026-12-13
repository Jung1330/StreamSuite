const api = typeof browser !== "undefined" ? browser : chrome;

const SVG = {
  logo: `<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="ext-g" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#22D3EE"/>
        <stop offset="100%" stop-color="#8B5CF6"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="#0E1422" stroke="url(#ext-g)" stroke-width="1.5"/>
    <path d="M7.5 13.5C7.5 12.7 8.1 12 9 12H11.5L15.6 8.8C16.2 8.3 17 8.8 17 9.5V22.5C17 23.2 16.2 23.7 15.6 23.2L11.5 20H9C8.1 20 7.5 19.3 7.5 18.5V13.5Z" fill="#E2F4FF"/>
    <path d="M19.5 13C20.6 13.9 21.2 14.9 21.2 16C21.2 17.1 20.6 18.1 19.5 19" stroke="#22D3EE" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M22.2 10.6C24 12.1 24.9 14 24.9 16C24.9 18 24 19.9 22.2 21.4" stroke="url(#ext-g)" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M24.2 6.8V10M22.6 8.4H25.8" stroke="#67E8F9" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
  bass: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3.5" y="2.5" width="13" height="15" rx="2.5"/>
    <circle cx="10" cy="11.5" r="3.4"/>
    <circle cx="10" cy="5.5" r="1"/>
  </svg>`,
  mono: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="7.5" cy="10" r="4.5"/>
    <circle cx="12.5" cy="10" r="4.5"/>
  </svg>`,
  shield: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M10 2.5L16.2 5V9.6C16.2 13.5 13.6 16.4 10 17.6C6.4 16.4 3.8 13.5 3.8 9.6V5L10 2.5Z"/>
    <path d="M7.5 10L9.2 11.7L12.7 8.2"/>
  </svg>`,
  reset: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 10A6 6 0 1 0 5.8 5.8L3.5 8"/>
    <path d="M3.5 4.2V8H7.3"/>
  </svg>`,
};

const TEXT = {
  tr: {
    subtitle: "Tarayıcı Ses Yükseltici (%600)",
    level: "Seviye",
    bassTitle: "Bass Boost",
    bassSub: "80 Hz Low-Shelf +8 dB",
    monoTitle: "Mono Ses",
    monoSub: "Sol ve sağ kanalı birleştirir",
    limiterTitle: "Soft Limiter (Cızırtı Önleyici)",
    limiterSub: "DynamicsCompressorNode patlama koruması",
    reset: "Normal (%100) Sıfırla",
    activeTabs: "Yükseltilen Sekmeler",
    restricted: "Bu sistem sayfasında ses yakalanamaz. Bir video/yayın sekmesi açın.",
  },
  en: {
    subtitle: "Browser Audio Booster (600%)",
    level: "Level",
    bassTitle: "Bass Boost",
    bassSub: "80 Hz Low-Shelf +8 dB",
    monoTitle: "Mono Audio",
    monoSub: "Downmixes stereo channels to mono",
    limiterTitle: "Soft Limiter (Anti-Clipping)",
    limiterSub: "DynamicsCompressorNode distortion guard",
    reset: "Reset to Normal (100%)",
    activeTabs: "Boosted Tabs",
    restricted: "Cannot boost internal browser pages. Open a video or audio tab.",
  },
};

let currentTab = null;
let lang = "tr";
let state = { boostPercent: 100, bassBoost: false, mono: false, limiter: true };
let activeTabs = [];
let errorMsg = "";
let peakInterval = null;

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function gainToDbText(pct) {
  const ratio = Math.max(1, pct / 100);
  const db = 20 * Math.log10(ratio);
  return `+${db.toFixed(1)} dB`;
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("edge://") ||
    url.startsWith("about:") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("moz-extension://")
  );
}

async function sendStateUpdate(nextState) {
  if (!currentTab?.id) return;
  state = { ...nextState };
  updateSliderVisuals();

  const res = await api.runtime.sendMessage({
    type: "UPDATE_TAB_STATE",
    tabId: currentTab.id,
    state,
  });

  if (!res?.ok) {
    errorMsg = res?.error || TEXT[lang].restricted;
    render();
  } else {
    errorMsg = "";
    state = res.state;
    await refreshActiveTabs();
  }
}

async function refreshActiveTabs() {
  const res = await api.runtime.sendMessage({ type: "GET_ACTIVE_TABS" });
  if (res?.ok) {
    activeTabs = res.tabs || [];
    const listEl = document.getElementById("active-tabs-container");
    if (listEl) listEl.innerHTML = renderActiveTabsInner();
    bindActiveTabButtons();
  }
}

function updateSliderVisuals() {
  const valEl = document.getElementById("ext-boost-val");
  const dbEl = document.getElementById("ext-boost-db");
  const sliderEl = document.getElementById("ext-slider");

  if (valEl) {
    valEl.textContent = `${Math.round(state.boostPercent)}%`;
    valEl.className = "boost-val";
    if (state.boostPercent >= 450) valEl.classList.add("danger");
    else if (state.boostPercent >= 280) valEl.classList.add("warn");
  }
  if (dbEl) {
    dbEl.textContent = gainToDbText(state.boostPercent);
  }
  if (sliderEl) {
    const pct = ((state.boostPercent - 100) / 500) * 100;
    sliderEl.style.setProperty("--pct", `${pct}%`);
  }
  document.querySelectorAll(".snap-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.snap) === Math.round(state.boostPercent));
  });
}

function renderActiveTabsInner() {
  if (!activeTabs.length) return "";
  const t = TEXT[lang];
  const items = activeTabs
    .map(
      (tb) => `
      <button class="active-tab-item" data-focus-tab="${tb.id}">
        <span class="active-tab-name">${escapeHtml(tb.title)}</span>
        <span class="active-tab-badge">${Math.round(tb.boostPercent)}%</span>
      </button>
    `
    )
    .join("");
  return `
    <div class="card" style="padding:10px">
      <div class="active-tabs-title">${escapeHtml(t.activeTabs)} (${activeTabs.length})</div>
      <div class="active-tab-list">${items}</div>
    </div>
  `;
}

function bindActiveTabButtons() {
  document.querySelectorAll("[data-focus-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.focusTab);
      await api.runtime.sendMessage({ type: "FOCUS_TAB", tabId: id });
      window.close();
    });
  });
}

function render() {
  const root = document.getElementById("popup-root");
  if (!root) return;
  const t = TEXT[lang];
  const restricted = isRestrictedUrl(currentTab?.url);

  root.innerHTML = `
    <header class="header">
      <div class="brand">
        ${SVG.logo}
        <div>
          <div class="brand-name">StreamAmp</div>
          <div class="brand-tag">${escapeHtml(t.subtitle)}</div>
        </div>
      </div>
      <div class="lang-switch">
        <button class="lang-btn ${lang === "tr" ? "active" : ""}" data-lang="tr">TR</button>
        <button class="lang-btn ${lang === "en" ? "active" : ""}" data-lang="en">EN</button>
      </div>
    </header>

    <div class="tab-banner">
      <span class="tab-title">${escapeHtml(currentTab?.title || "Active Tab")}</span>
    </div>

    ${restricted || errorMsg ? `<div class="error-box">${escapeHtml(errorMsg || t.restricted)}</div>` : ""}

    <div class="card" style="${restricted ? "opacity:0.45; pointer-events:none" : ""}">
      <div class="boost-head">
        <div class="boost-val" id="ext-boost-val">${Math.round(state.boostPercent)}%</div>
        <div class="boost-db" id="ext-boost-db">${gainToDbText(state.boostPercent)}</div>
      </div>
      <input
        type="range"
        id="ext-slider"
        class="slider"
        min="100"
        max="600"
        step="5"
        value="${state.boostPercent}"
      />
      <div class="snap-row">
        ${[100, 200, 350, 600]
          .map((v) => `<button class="snap-btn" data-snap="${v}">${v}%</button>`)
          .join("")}
      </div>
      <div class="meter-wrap">
        <span class="meter-label">${escapeHtml(t.level)}</span>
        <div class="meter-track"><div class="meter-fill" id="ext-meter-fill"></div></div>
      </div>
    </div>

    <div class="card toggles" style="${restricted ? "opacity:0.45; pointer-events:none" : ""}">
      <div class="toggle-row">
        <div class="toggle-left">
          <span class="toggle-icon">${SVG.bass}</span>
          <div>
            <div class="toggle-name">${escapeHtml(t.bassTitle)}</div>
            <div class="toggle-sub">${escapeHtml(t.bassSub)}</div>
          </div>
        </div>
        <label class="switch">
          <input type="checkbox" id="ext-bass" ${state.bassBoost ? "checked" : ""} />
          <span class="switch-slider"></span>
        </label>
      </div>

      <div class="toggle-row">
        <div class="toggle-left">
          <span class="toggle-icon">${SVG.mono}</span>
          <div>
            <div class="toggle-name">${escapeHtml(t.monoTitle)}</div>
            <div class="toggle-sub">${escapeHtml(t.monoSub)}</div>
          </div>
        </div>
        <label class="switch">
          <input type="checkbox" id="ext-mono" ${state.mono ? "checked" : ""} />
          <span class="switch-slider"></span>
        </label>
      </div>

      <div class="toggle-row">
        <div class="toggle-left">
          <span class="toggle-icon">${SVG.shield}</span>
          <div>
            <div class="toggle-name">${escapeHtml(t.limiterTitle)}</div>
            <div class="toggle-sub">${escapeHtml(t.limiterSub)}</div>
          </div>
        </div>
        <label class="switch">
          <input type="checkbox" id="ext-limiter" ${state.limiter !== false ? "checked" : ""} />
          <span class="switch-slider"></span>
        </label>
      </div>
    </div>

    <div class="footer-row">
      <button class="reset-btn" id="ext-reset" ${restricted ? "disabled" : ""}>
        ${SVG.reset}<span>${escapeHtml(t.reset)}</span>
      </button>
    </div>

    <div id="active-tabs-container">${renderActiveTabsInner()}</div>
  `;

  updateSliderVisuals();

  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      lang = btn.dataset.lang;
      await api.storage.local.set({ streamamp_lang: lang });
      render();
    });
  });

  document.getElementById("ext-slider")?.addEventListener("input", (e) => {
    const val = Number(e.target.value);
    void sendStateUpdate({ ...state, boostPercent: val });
  });

  document.querySelectorAll(".snap-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = Number(btn.dataset.snap);
      const slider = document.getElementById("ext-slider");
      if (slider) slider.value = String(val);
      void sendStateUpdate({ ...state, boostPercent: val });
    });
  });

  document.getElementById("ext-bass")?.addEventListener("change", (e) => {
    void sendStateUpdate({ ...state, bassBoost: e.target.checked });
  });

  document.getElementById("ext-mono")?.addEventListener("change", (e) => {
    void sendStateUpdate({ ...state, mono: e.target.checked });
  });

  document.getElementById("ext-limiter")?.addEventListener("change", (e) => {
    void sendStateUpdate({ ...state, limiter: e.target.checked });
  });

  document.getElementById("ext-reset")?.addEventListener("click", async () => {
    if (!currentTab?.id) return;
    const res = await api.runtime.sendMessage({
      type: "RESET_TAB",
      tabId: currentTab.id,
    });
    if (res?.ok) {
      state = res.state;
      errorMsg = "";
      await refreshActiveTabs();
      render();
    }
  });

  bindActiveTabButtons();
}

async function init() {
  try {
    const saved = await api.storage.local.get("streamamp_lang");
    if (saved?.streamamp_lang === "en" || saved?.streamamp_lang === "tr") {
      lang = saved.streamamp_lang;
    }
  } catch {}

  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  currentTab = tabs?.[0] || null;

  if (currentTab?.id) {
    const res = await api.runtime.sendMessage({
      type: "GET_TAB_STATE",
      tabId: currentTab.id,
    });
    if (res?.ok && res.state) {
      state = res.state;
    }
  }

  const activeRes = await api.runtime.sendMessage({ type: "GET_ACTIVE_TABS" });
  if (activeRes?.ok) {
    activeTabs = activeRes.tabs || [];
  }

  render();

  peakInterval = window.setInterval(async () => {
    if (!currentTab?.id) return;
    const res = await api.runtime
      .sendMessage({ type: "GET_PEAK", tabId: currentTab.id })
      .catch(() => null);
    const fill = document.getElementById("ext-meter-fill");
    if (fill && res?.ok) {
      fill.style.width = `${Math.min(100, Math.round((res.peak || 0) * 100))}%`;
    }
  }, 80);

  window.addEventListener("unload", () => {
    if (peakInterval) clearInterval(peakInterval);
  });
}

void init();
