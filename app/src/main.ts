import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { drawEqResponseCurve } from "./eqCurve";
import { dictionaries } from "./i18n";
import { getDeviceIcon, getPresetIcon, icons } from "./icons";
import {
  AppSnapshot,
  AudioSettings,
  boostPercentToDb,
  EQ_LABELS,
  Lang,
  PeakData,
} from "./types";

const EQUALIZER_APO_URL = "https://sourceforge.net/projects/equalizerapo/";

type ModalType = "none" | "apo-guide" | "save-preset" | "apo-preview" | "extension";

let snapshot: AppSnapshot | null = null;
let activeModal: ModalType = "none";
let apoPreviewText = "";
let latestPeak: PeakData = {
  left: 0,
  right: 0,
  master: 0,
  clipping: false,
  endpointVolume: 1,
  muted: false,
};
let peakHoldL = 0;
let peakHoldR = 0;
let peakHoldTimerL = 0;
let peakHoldTimerR = 0;
let syncTimer: number | null = null;
let pendingSettings: AudioSettings | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dict() {
  const lang: Lang = snapshot?.language === "en" ? "en" : "tr";
  return dictionaries[lang];
}

function presetDisplayName(id: string, fallbackName: string): string {
  return dict().presetNames[id] ?? fallbackName;
}

function scheduleSettingsPush(next: AudioSettings): void {
  if (!snapshot) return;
  snapshot.settings = { ...next, eqBands: [...next.eqBands] };
  pendingSettings = snapshot.settings;

  // Immediate local visual update for 60fps responsiveness
  const canvas = document.getElementById("eq-curve-canvas") as HTMLCanvasElement | null;
  if (canvas) {
    drawEqResponseCurve(canvas, snapshot.settings, latestPeak.master);
  }

  if (syncTimer !== null) {
    window.clearTimeout(syncTimer);
  }
  syncTimer = window.setTimeout(async () => {
    syncTimer = null;
    if (!pendingSettings) return;
    const toSend = pendingSettings;
    pendingSettings = null;
    if (isTauriRuntime()) {
      try {
        const updated = await invoke<AppSnapshot>("update_settings", { settings: toSend });
        snapshot = updated;
        updateLiveReadouts();
      } catch (err) {
        console.error("update_settings error:", err);
      }
    }
  }, 18);
}

function updateLiveReadouts(): void {
  if (!snapshot) return;
  const s = snapshot.settings;
  const t = dict();
  const boostDb = boostPercentToDb(s.boostPercent);

  const pctEl = document.getElementById("boost-percent-readout");
  const dbEl = document.getElementById("boost-db-readout");
  const effEl = document.getElementById("boost-eff-readout");
  const sliderEl = document.getElementById("boost-slider") as HTMLInputElement | null;

  if (pctEl) {
    pctEl.textContent = `${Math.round(s.boostPercent)}%`;
    pctEl.className = "boost-percent-big";
    if (!s.bypassed) {
      if (s.boostPercent >= 400) pctEl.classList.add("danger");
      else if (s.boostPercent >= 275) pctEl.classList.add("warn");
    }
  }

  if (dbEl) {
    dbEl.textContent = s.bypassed ? "0.0 dB" : `+${boostDb.toFixed(1)} dB`;
  }

  if (effEl) {
    if (!s.bypassed && s.clippingGuard && snapshot.apoStatus.guardReductionDb > 0.05) {
      effEl.textContent = `${t.guardTrimming}: -${snapshot.apoStatus.guardReductionDb.toFixed(1)} dB`;
      effEl.style.display = "block";
    } else {
      effEl.style.display = "none";
    }
  }

  if (sliderEl) {
    const pct = ((s.boostPercent - 100) / 400) * 100;
    sliderEl.style.setProperty("--pct", `${pct}%`);
    if (s.boostPercent >= 400) {
      sliderEl.style.setProperty("--slider-color", "#f59e0b");
      sliderEl.style.setProperty("--slider-color-end", "#ef4444");
      sliderEl.style.setProperty("--slider-thumb", "#ef4444");
    } else if (s.boostPercent >= 275) {
      sliderEl.style.setProperty("--slider-color", "#38bdf8");
      sliderEl.style.setProperty("--slider-color-end", "#f59e0b");
      sliderEl.style.setProperty("--slider-thumb", "#f59e0b");
    } else {
      sliderEl.style.setProperty("--slider-color", "#22d3ee");
      sliderEl.style.setProperty("--slider-color-end", "#818cf8");
      sliderEl.style.setProperty("--slider-thumb", "#38bdf8");
    }
  }

  const bassVal = document.getElementById("bass-val-badge");
  const bassSlider = document.getElementById("bass-slider") as HTMLInputElement | null;
  if (bassVal) bassVal.textContent = `+${s.bassBoostDb.toFixed(1)} dB`;
  if (bassSlider) {
    bassSlider.style.setProperty("--pct", `${(s.bassBoostDb / 12) * 100}%`);
  }

  const apoLatency = document.getElementById("apo-latency-readout");
  if (apoLatency && snapshot.apoStatus.installed && snapshot.apoStatus.writable) {
    apoLatency.textContent = `${t.apoConnected} (${snapshot.apoStatus.lastWriteMs.toFixed(1)} ms)`;
  }

  const canvas = document.getElementById("eq-curve-canvas") as HTMLCanvasElement | null;
  if (canvas) {
    drawEqResponseCurve(canvas, s, latestPeak.master);
  }
}

function updatePeakMeterDom(peak: PeakData): void {
  latestPeak = peak;
  const now = performance.now();

  if (peak.left >= peakHoldL) {
    peakHoldL = peak.left;
    peakHoldTimerL = now;
  } else if (now - peakHoldTimerL > 750) {
    peakHoldL = Math.max(peak.left, peakHoldL - 0.03);
  }

  if (peak.right >= peakHoldR) {
    peakHoldR = peak.right;
    peakHoldTimerR = now;
  } else if (now - peakHoldTimerR > 750) {
    peakHoldR = Math.max(peak.right, peakHoldR - 0.03);
  }

  const fillL = document.getElementById("meter-fill-l");
  const fillR = document.getElementById("meter-fill-r");
  const holdL = document.getElementById("meter-hold-l");
  const holdR = document.getElementById("meter-hold-r");
  const clipBadge = document.getElementById("clip-badge");
  const winVolEl = document.getElementById("win-vol-readout");

  if (fillL) fillL.style.width = `${Math.min(100, peak.left * 100).toFixed(1)}%`;
  if (fillR) fillR.style.width = `${Math.min(100, peak.right * 100).toFixed(1)}%`;
  if (holdL) {
    holdL.style.left = `${Math.min(99, peakHoldL * 100).toFixed(1)}%`;
    holdL.style.opacity = peakHoldL > 0.02 ? "0.9" : "0";
  }
  if (holdR) {
    holdR.style.left = `${Math.min(99, peakHoldR * 100).toFixed(1)}%`;
    holdR.style.opacity = peakHoldR > 0.02 ? "0.9" : "0";
  }

  if (clipBadge && snapshot) {
    const t = dict();
    const isHighRisk =
      peak.clipping ||
      (!snapshot.settings.bypassed &&
        !snapshot.settings.clippingGuard &&
        snapshot.settings.boostPercent >= 350 &&
        peak.master >= 0.72);
    clipBadge.classList.toggle("clipping", isHighRisk);
    clipBadge.innerHTML = isHighRisk
      ? `${icons.warning}<span>${t.clipWarning}</span>`
      : `${icons.check}<span>${t.cleanSignal}</span>`;
  }

  if (winVolEl && snapshot) {
    const t = dict();
    const pct = Math.round(peak.endpointVolume * 100);
    winVolEl.textContent = peak.muted
      ? `${t.windowsVolLabel}: ${t.mutedLabel}`
      : `${t.windowsVolLabel}: ${pct}%`;
  }

  if (snapshot && peak.master > 0.01) {
    const canvas = document.getElementById("eq-curve-canvas") as HTMLCanvasElement | null;
    if (canvas) {
      drawEqResponseCurve(canvas, snapshot.settings, peak.master);
    }
  }
}

function renderModal(): string {
  if (!snapshot || activeModal === "none") return "";
  const t = dict();

  if (activeModal === "apo-guide") {
    return `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="modal-title">${escapeHtml(t.apoModalTitle)}</div>
            <button class="win-btn" data-close-modal="1" aria-label="${escapeHtml(t.closeBtn)}">${icons.close}</button>
          </div>
          <div class="modal-body">
            <p>${escapeHtml(t.apoModalIntro)}</p>
            <ol class="step-list">
              <li class="step-item"><span class="step-num">1</span><span>${escapeHtml(t.apoStep1)}</span></li>
              <li class="step-item"><span class="step-num">2</span><span>${escapeHtml(t.apoStep2)}</span></li>
              <li class="step-item"><span class="step-num">3</span><span>${escapeHtml(t.apoStep3)}</span></li>
              <li class="step-item"><span class="step-num">4</span><span>${escapeHtml(t.apoStep4)}</span></li>
            </ol>
            <div class="card-sub">${escapeHtml(t.apoPathLabel)}: <code>${escapeHtml(snapshot.apoStatus.configPath)}</code></div>
          </div>
          <div class="modal-actions">
            <button class="btn" id="modal-recheck-btn">${icons.refresh}<span>${escapeHtml(t.apoRecheckBtn)}</span></button>
            <button class="btn btn-primary" id="modal-download-apo-btn">${icons.externalLink}<span>${escapeHtml(t.apoDownloadBtn)}</span></button>
          </div>
        </div>
      </div>
    `;
  }

  if (activeModal === "save-preset") {
    return `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="modal" role="dialog" aria-modal="true" style="max-width:410px">
          <div class="modal-head">
            <div class="modal-title">${escapeHtml(t.saveModalTitle)}</div>
            <button class="win-btn" data-close-modal="1">${icons.close}</button>
          </div>
          <div class="modal-body">
            <input type="text" id="preset-name-input" class="text-input" maxlength="32" placeholder="${escapeHtml(t.saveModalPlaceholder)}" autofocus />
          </div>
          <div class="modal-actions">
            <button class="btn" data-close-modal="1">${escapeHtml(t.cancelBtn)}</button>
            <button class="btn btn-primary" id="confirm-save-preset-btn">${icons.save}<span>${escapeHtml(t.saveModalConfirm)}</span></button>
          </div>
        </div>
      </div>
    `;
  }

  if (activeModal === "apo-preview") {
    return `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="modal-title">${escapeHtml(t.previewModalTitle)}</div>
            <button class="win-btn" data-close-modal="1">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div class="card-sub">${escapeHtml(t.previewModalSub)}</div>
            <pre class="code-block">${escapeHtml(apoPreviewText)}</pre>
          </div>
          <div class="modal-actions">
            <button class="btn btn-primary" data-close-modal="1">${escapeHtml(t.closeBtn)}</button>
          </div>
        </div>
      </div>
    `;
  }

  if (activeModal === "extension") {
    return `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="modal-title">${escapeHtml(t.extModalTitle)}</div>
            <button class="win-btn" data-close-modal="1">${icons.close}</button>
          </div>
          <div class="modal-body">
            <p>${escapeHtml(t.extModalIntro)}</p>
            <ul class="step-list">
              <li class="step-item"><span class="step-num">1</span><span>${escapeHtml(t.extFeat1)}</span></li>
              <li class="step-item"><span class="step-num">2</span><span>${escapeHtml(t.extFeat2)}</span></li>
              <li class="step-item"><span class="step-num">3</span><span>${escapeHtml(t.extFeat3)}</span></li>
            </ul>
            <div class="code-block">${escapeHtml(t.extInstallNote)}</div>
          </div>
          <div class="modal-actions">
            <button class="btn btn-primary" data-close-modal="1">${escapeHtml(t.closeBtn)}</button>
          </div>
        </div>
      </div>
    `;
  }

  return "";
}

function render(): void {
  const root = document.getElementById("app");
  if (!root || !snapshot) return;

  const t = dict();
  const s = snapshot.settings;
  const apo = snapshot.apoStatus;
  const activeDev = snapshot.devices.find((d) => d.id === snapshot!.activeDeviceId);
  const activeDevIcon = getDeviceIcon(activeDev?.kind ?? "audio");

  const deviceOptions =
    snapshot.devices.length > 0
      ? snapshot.devices
          .map((dev) => {
            const hasSaved = snapshot!.deviceProfileIds.includes(dev.id);
            const badges: string[] = [];
            if (dev.isDefault) badges.push(t.defaultBadge);
            if (hasSaved && snapshot!.perDeviceProfiles) badges.push(t.savedProfileBadge);
            const suffix = badges.length > 0 ? ` [${badges.join(" · ")}]` : "";
            return `<option value="${escapeHtml(dev.id)}" ${dev.id === snapshot!.activeDeviceId ? "selected" : ""}>${escapeHtml(dev.name + suffix)}</option>`;
          })
          .join("")
      : `<option value="">${escapeHtml(t.noDevices)}</option>`;

  const apoBannerHtml = !apo.installed
    ? `
      <div class="apo-banner">
        <div class="apo-banner-left">
          <div class="apo-banner-icon">${icons.info}</div>
          <div>
            <div class="apo-banner-title">${escapeHtml(t.apoMissingTitle)}</div>
            <div class="apo-banner-desc">${escapeHtml(t.apoMissingDesc)}</div>
          </div>
        </div>
        <div class="apo-banner-actions">
          <button class="btn btn-amber" id="open-apo-guide-btn">${icons.externalLink}<span>${escapeHtml(t.apoGuideBtn)}</span></button>
          <button class="btn" id="banner-recheck-btn">${icons.refresh}<span>${escapeHtml(t.apoRecheckBtn)}</span></button>
        </div>
      </div>
    `
    : "";

  const builtinPresetHtml = snapshot.builtinPresets
    .map((p) => {
      const isActive = s.activePresetId === p.id;
      return `
        <button class="preset-pill ${isActive ? "active" : ""}" data-preset-id="${escapeHtml(p.id)}">
          ${getPresetIcon(p.id)}
          <span>${escapeHtml(presetDisplayName(p.id, p.name))}</span>
        </button>
      `;
    })
    .join("");

  const customPresetHtml = snapshot.customPresets
    .map((p) => {
      const isActive = s.activePresetId === p.id;
      return `
        <button class="preset-pill ${isActive ? "active" : ""}" data-preset-id="${escapeHtml(p.id)}">
          ${icons.presetCustom}
          <span>${escapeHtml(p.name)}</span>
          <span class="preset-del" data-delete-preset="${escapeHtml(p.id)}" title="Delete">${icons.trash}</span>
        </button>
      `;
    })
    .join("");

  const eqBandsHtml = EQ_LABELS.map((label, idx) => {
    const val = s.eqBands[idx] ?? 0;
    const cls = val > 0.05 ? "pos" : val < -0.05 ? "neg" : "";
    const txt = val > 0.05 ? `+${val.toFixed(1)}` : val.toFixed(1);
    return `
      <div class="eq-band" data-band-box="${idx}">
        <div class="eq-db ${cls}" id="eq-db-${idx}">${txt}</div>
        <div class="eq-fader-wrap">
          <div class="eq-zero-mark"></div>
          <input
            type="range"
            class="eq-vertical"
            min="-12"
            max="12"
            step="0.5"
            value="${val}"
            data-eq-index="${idx}"
            title="${label} Hz (${t.eqHint})"
          />
        </div>
        <div class="eq-freq">${label}</div>
      </div>
    `;
  }).join("");

  const boostTicks = [100, 200, 300, 400, 500]
    .map(
      (v) =>
        `<button class="tick-btn ${Math.round(s.boostPercent) === v ? "active" : ""}" data-boost-snap="${v}">${v}%</button>`
    )
    .join("");

  const ceilingOptions = [12, 15, 18]
    .map(
      (c) =>
        `<button class="mini-pill ${Math.round(s.safeCeilingDb) === c ? "active" : ""}" data-ceiling="${c}">+${c} dB</button>`
    )
    .join("");

  const apoDotClass = apo.installed ? (apo.writable ? "ok" : "err") : "warn";
  const apoStatusText = apo.installed
    ? apo.writable
      ? `${t.apoConnected} (${apo.lastWriteMs.toFixed(1)} ms)`
      : `${t.apoWriteError}${apo.error ? `: ${apo.error}` : ""}`
    : t.apoNotInstalled;

  root.innerHTML = `
    <div class="shell ${s.bypassed ? "is-bypassed" : ""}">
      <header class="titlebar" data-tauri-drag-region>
        <div class="brand">
          <div class="brand-icon">${icons.logo}</div>
          <div class="brand-text">
            <span class="brand-title">StreamAmp</span>
            <span class="brand-sub">${escapeHtml(t.appSubtitle)}</span>
          </div>
        </div>

        <div class="titlebar-center">
          <div class="device-picker" title="${escapeHtml(t.deviceSelectorLabel)}">
            <span class="device-picker-icon">${activeDevIcon}</span>
            <select class="device-select" id="device-select">${deviceOptions}</select>
          </div>
          <button class="icon-btn" id="refresh-devices-btn" title="${escapeHtml(t.refreshDevices)}">
            ${icons.refresh}
          </button>
        </div>

        <div class="titlebar-right">
          <div class="lang-switch" role="group" aria-label="Language">
            <button class="lang-btn ${snapshot.language === "tr" ? "active" : ""}" data-lang="tr">TR</button>
            <button class="lang-btn ${snapshot.language === "en" ? "active" : ""}" data-lang="en">EN</button>
          </div>
          <div class="win-controls">
            <button class="win-btn" id="win-min-btn" title="Minimize">${icons.minimize}</button>
            <button class="win-btn close" id="win-close-btn" title="${escapeHtml(t.trayHint)}">${icons.close}</button>
          </div>
        </div>
      </header>

      ${apoBannerHtml}

      <main class="workspace">
        <!-- LEFT COLUMN -->
        <section class="col-left">
          <!-- Master Boost Hero -->
          <div class="card boost-card">
            <div class="card-header">
              <div class="card-title-group">
                <span class="card-icon">${icons.boost}</span>
                <div>
                  <div class="card-title">${escapeHtml(t.masterBoostTitle)}</div>
                  <div class="card-sub">${escapeHtml(t.masterBoostSub)}</div>
                </div>
              </div>
              <span class="status-pill ${s.bypassed ? "bypassed" : ""}">
                ${escapeHtml(s.bypassed ? t.statusBypassed : t.statusActive)}
              </span>
            </div>

            <div class="boost-readout-row">
              <div class="boost-percent-big" id="boost-percent-readout">${Math.round(s.boostPercent)}%</div>
              <div class="boost-db-stack">
                <div class="boost-db-val" id="boost-db-readout">+${boostPercentToDb(s.boostPercent).toFixed(1)} dB</div>
                <div class="boost-db-effective" id="boost-eff-readout" style="display:none"></div>
              </div>
            </div>

            <div class="slider-wrap">
              <input
                type="range"
                id="boost-slider"
                class="fluent-slider"
                min="100"
                max="500"
                step="5"
                value="${s.boostPercent}"
              />
            </div>

            <div class="boost-ticks">${boostTicks}</div>

            <button class="bypass-btn ${s.bypassed ? "is-bypassed" : ""}" id="bypass-btn">
              <span class="bypass-btn-left">
                ${icons.power}
                <span>${escapeHtml(s.bypassed ? t.bypassBtnBypassed : t.bypassBtnActive)}</span>
              </span>
              <span class="kbd-pill">Ctrl+Alt+B</span>
            </button>
          </div>

          <!-- Live WASAPI Peak Meter + Clipping Guard -->
          <div class="card">
            <div class="card-header">
              <div class="card-title-group">
                <span class="card-icon">${icons.shield}</span>
                <div class="card-title">${escapeHtml(t.peakMeterTitle)}</div>
              </div>
              <span class="clip-badge" id="clip-badge">
                ${icons.check}<span>${escapeHtml(t.cleanSignal)}</span>
              </span>
            </div>

            <div class="meter-section">
              <div class="meter-row">
                <span class="meter-ch">L</span>
                <div class="meter-track">
                  <div class="meter-fill" id="meter-fill-l"></div>
                  <div class="meter-peak-hold" id="meter-hold-l"></div>
                </div>
              </div>
              <div class="meter-row">
                <span class="meter-ch">R</span>
                <div class="meter-track">
                  <div class="meter-fill" id="meter-fill-r"></div>
                  <div class="meter-peak-hold" id="meter-hold-r"></div>
                </div>
              </div>
              <div class="meter-meta">
                <span id="win-vol-readout">${escapeHtml(t.windowsVolLabel)}: ${Math.round(latestPeak.endpointVolume * 100)}%</span>
                <span>0 dBFS</span>
              </div>
            </div>

            <div class="divider"></div>

            <div class="toggle-row">
              <div class="toggle-info">
                <span class="toggle-label">${escapeHtml(t.clippingGuardLabel)}</span>
                <span class="toggle-sub">${escapeHtml(t.clippingGuardSub)}</span>
              </div>
              <label class="switch">
                <input type="checkbox" id="clipping-guard-toggle" ${s.clippingGuard ? "checked" : ""} />
                <span class="switch-slider"></span>
              </label>
            </div>

            <div class="ceiling-row" style="opacity: ${s.clippingGuard ? "1" : "0.4"}; pointer-events: ${s.clippingGuard ? "auto" : "none"}">
              <span class="card-sub">${escapeHtml(t.safeCeilingLabel)}</span>
              <div class="ceiling-pills">${ceilingOptions}</div>
            </div>
          </div>

          <!-- Bass Boost & Voice Clarity -->
          <div class="card tone-card">
            <div>
              <div class="bass-header">
                <div class="toggle-info">
                  <span class="toggle-label">${icons.bass}<span>${escapeHtml(t.bassBoostLabel)}</span></span>
                  <span class="toggle-sub">${escapeHtml(t.bassBoostSub)}</span>
                </div>
                <span class="val-badge" id="bass-val-badge">+${s.bassBoostDb.toFixed(1)} dB</span>
              </div>
              <div class="slider-wrap">
                <input
                  type="range"
                  id="bass-slider"
                  class="fluent-slider"
                  min="0"
                  max="12"
                  step="0.5"
                  value="${s.bassBoostDb}"
                />
              </div>
            </div>

            <div class="divider"></div>

            <div class="toggle-row">
              <div class="toggle-info">
                <span class="toggle-label">${icons.voice}<span>${escapeHtml(t.voiceClarityLabel)}</span></span>
                <span class="toggle-sub">${escapeHtml(t.voiceClaritySub)}</span>
              </div>
              <label class="switch">
                <input type="checkbox" id="voice-clarity-toggle" ${s.voiceClarity ? "checked" : ""} />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>
        </section>

        <!-- RIGHT COLUMN -->
        <section class="col-right">
          <!-- Presets -->
          <div class="card presets-card">
            <div class="card-header">
              <div class="card-title-group">
                <span class="card-icon">${icons.sliders}</span>
                <div class="card-title">${escapeHtml(t.presetsTitle)}</div>
              </div>
              <button class="btn" id="save-preset-btn">${icons.plus}<span>${escapeHtml(t.savePresetBtn)}</span></button>
            </div>
            <div class="preset-grid">
              ${builtinPresetHtml}
              ${customPresetHtml}
            </div>
          </div>

          <!-- Frequency Response Curve + 10-Band EQ -->
          <div class="card eq-stage-card">
            <div class="card-header" style="margin-bottom:2px">
              <div class="card-title-group">
                <span class="card-icon">${icons.audio}</span>
                <div>
                  <div class="card-title">${escapeHtml(t.eqTitle)}</div>
                  <div class="card-sub">${escapeHtml(t.eqHint)}</div>
                </div>
              </div>
              <button class="btn" id="reset-eq-btn">${icons.reset}<span>${escapeHtml(t.resetEqBtn)}</span></button>
            </div>

            <div class="curve-box" title="${escapeHtml(t.freqResponseTitle)}">
              <canvas id="eq-curve-canvas" class="curve-canvas"></canvas>
            </div>

            <div class="eq-bands-grid">${eqBandsHtml}</div>
          </div>
        </section>
      </main>

      <footer class="statusbar">
        <div class="status-group">
          <span class="status-chip">
            <span class="status-dot ${apoDotClass}"></span>
            <span id="apo-latency-readout">${escapeHtml(apoStatusText)}</span>
          </span>
          <label class="inline-toggle" title="${escapeHtml(t.perDeviceHint)}">
            <input type="checkbox" id="per-device-toggle" ${snapshot.perDeviceProfiles ? "checked" : ""} />
            <span>${escapeHtml(t.perDeviceProfiles)}</span>
          </label>
        </div>

        <div class="status-group">
          <button class="status-link" id="open-preview-btn">${icons.code}<span>${escapeHtml(t.apoPreviewBtn)}</span></button>
          <button class="status-link" id="open-ext-modal-btn">${icons.puzzle}<span>${escapeHtml(t.extensionBtn)}</span></button>
        </div>
      </footer>

      ${renderModal()}
    </div>
  `;

  bindEvents();
  updateLiveReadouts();
  updatePeakMeterDom(latestPeak);
}

function bindEvents(): void {
  if (!snapshot) return;

  // Window controls
  document.getElementById("win-min-btn")?.addEventListener("click", () => {
    if (isTauriRuntime()) void getCurrentWindow().minimize();
  });
  document.getElementById("win-close-btn")?.addEventListener("click", () => {
    if (isTauriRuntime()) void getCurrentWindow().hide();
  });

  // Language switcher
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const lang = btn.dataset.lang as Lang;
      if (!lang || !snapshot) return;
      if (isTauriRuntime()) {
        snapshot = await invoke<AppSnapshot>("set_language", { language: lang });
      } else {
        snapshot.language = lang;
      }
      render();
    });
  });

  // Device selector
  document.getElementById("device-select")?.addEventListener("change", async (e) => {
    const deviceId = (e.target as HTMLSelectElement).value;
    if (!deviceId || !isTauriRuntime()) return;
    snapshot = await invoke<AppSnapshot>("select_device", { deviceId });
    render();
  });

  document.getElementById("refresh-devices-btn")?.addEventListener("click", async () => {
    if (!isTauriRuntime()) return;
    snapshot = await invoke<AppSnapshot>("refresh_devices");
    render();
  });

  // APO Banner actions
  document.getElementById("open-apo-guide-btn")?.addEventListener("click", () => {
    activeModal = "apo-guide";
    render();
  });

  const handleRecheckApo = async () => {
    if (!isTauriRuntime()) return;
    snapshot = await invoke<AppSnapshot>("recheck_apo");
    if (snapshot.apoStatus.installed && activeModal === "apo-guide") {
      activeModal = "none";
    }
    render();
  };
  document.getElementById("banner-recheck-btn")?.addEventListener("click", handleRecheckApo);
  document.getElementById("modal-recheck-btn")?.addEventListener("click", handleRecheckApo);

  document.getElementById("modal-download-apo-btn")?.addEventListener("click", async () => {
    if (isTauriRuntime()) {
      await openUrl(EQUALIZER_APO_URL);
    } else {
      window.open(EQUALIZER_APO_URL, "_blank");
    }
  });

  // Master Boost slider
  document.getElementById("boost-slider")?.addEventListener("input", (e) => {
    if (!snapshot) return;
    const val = Number((e.target as HTMLInputElement).value);
    const next: AudioSettings = {
      ...snapshot.settings,
      boostPercent: val,
      bypassed: false,
      activePresetId: "custom",
    };
    scheduleSettingsPush(next);
    updateLiveReadouts();
    document.querySelectorAll<HTMLButtonElement>("[data-boost-snap]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.boostSnap) === Math.round(val));
    });
  });

  // Boost quick snap buttons
  document.querySelectorAll<HTMLButtonElement>("[data-boost-snap]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!snapshot) return;
      const val = Number(btn.dataset.boostSnap);
      const next: AudioSettings = {
        ...snapshot.settings,
        boostPercent: val,
        bypassed: false,
      };
      if (isTauriRuntime()) {
        snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
      } else {
        snapshot.settings = next;
      }
      render();
    });
  });

  // Bypass toggle
  document.getElementById("bypass-btn")?.addEventListener("click", async () => {
    if (!snapshot) return;
    if (isTauriRuntime()) {
      snapshot = await invoke<AppSnapshot>("toggle_bypass");
    } else {
      snapshot.settings.bypassed = !snapshot.settings.bypassed;
    }
    render();
  });

  // Clipping guard toggle
  document.getElementById("clipping-guard-toggle")?.addEventListener("change", async (e) => {
    if (!snapshot) return;
    const checked = (e.target as HTMLInputElement).checked;
    const next: AudioSettings = { ...snapshot.settings, clippingGuard: checked };
    if (isTauriRuntime()) {
      snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
    } else {
      snapshot.settings = next;
    }
    render();
  });

  // Safe ceiling pills
  document.querySelectorAll<HTMLButtonElement>("[data-ceiling]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!snapshot) return;
      const ceiling = Number(btn.dataset.ceiling);
      const next: AudioSettings = { ...snapshot.settings, safeCeilingDb: ceiling };
      if (isTauriRuntime()) {
        snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
      } else {
        snapshot.settings = next;
      }
      render();
    });
  });

  // Bass Boost slider
  document.getElementById("bass-slider")?.addEventListener("input", (e) => {
    if (!snapshot) return;
    const val = Number((e.target as HTMLInputElement).value);
    const next: AudioSettings = {
      ...snapshot.settings,
      bassBoostDb: val,
      bypassed: false,
      activePresetId: "custom",
    };
    scheduleSettingsPush(next);
    updateLiveReadouts();
  });

  // Voice Clarity toggle
  document.getElementById("voice-clarity-toggle")?.addEventListener("change", async (e) => {
    if (!snapshot) return;
    const checked = (e.target as HTMLInputElement).checked;
    const next: AudioSettings = {
      ...snapshot.settings,
      voiceClarity: checked,
      bypassed: false,
      activePresetId: "custom",
    };
    if (isTauriRuntime()) {
      snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
    } else {
      snapshot.settings = next;
    }
    render();
  });

  // Presets click & delete
  document.querySelectorAll<HTMLElement>("[data-delete-preset]").forEach((delEl) => {
    delEl.addEventListener("click", async (e) => {
      e.stopPropagation();
      const presetId = delEl.dataset.deletePreset;
      if (!presetId || !isTauriRuntime()) return;
      snapshot = await invoke<AppSnapshot>("delete_custom_preset", { presetId });
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-preset-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const presetId = btn.dataset.presetId;
      if (!presetId || !snapshot) return;
      if (isTauriRuntime()) {
        snapshot = await invoke<AppSnapshot>("apply_preset", { presetId });
      }
      render();
    });
  });

  // 10-Band EQ vertical faders
  document.querySelectorAll<HTMLInputElement>("[data-eq-index]").forEach((slider) => {
    const idx = Number(slider.dataset.eqIndex);

    slider.addEventListener("input", () => {
      if (!snapshot) return;
      const val = Number(slider.value);
      const bands = [...snapshot.settings.eqBands];
      bands[idx] = val;
      const dbLabel = document.getElementById(`eq-db-${idx}`);
      if (dbLabel) {
        dbLabel.textContent = val > 0.05 ? `+${val.toFixed(1)}` : val.toFixed(1);
        dbLabel.className = `eq-db ${val > 0.05 ? "pos" : val < -0.05 ? "neg" : ""}`;
      }
      scheduleSettingsPush({
        ...snapshot.settings,
        eqBands: bands,
        bypassed: false,
        activePresetId: "custom",
      });
    });

    slider.addEventListener("dblclick", async () => {
      if (!snapshot) return;
      const bands = [...snapshot.settings.eqBands];
      bands[idx] = 0;
      const next: AudioSettings = {
        ...snapshot.settings,
        eqBands: bands,
        activePresetId: "custom",
      };
      if (isTauriRuntime()) {
        snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
      } else {
        snapshot.settings = next;
      }
      render();
    });
  });

  // Reset EQ button
  document.getElementById("reset-eq-btn")?.addEventListener("click", async () => {
    if (!snapshot) return;
    const next: AudioSettings = {
      ...snapshot.settings,
      eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      activePresetId: "custom",
    };
    if (isTauriRuntime()) {
      snapshot = await invoke<AppSnapshot>("update_settings", { settings: next });
    } else {
      snapshot.settings = next;
    }
    render();
  });

  // Per-device profile toggle
  document.getElementById("per-device-toggle")?.addEventListener("change", async (e) => {
    if (!snapshot) return;
    const enabled = (e.target as HTMLInputElement).checked;
    if (isTauriRuntime()) {
      snapshot = await invoke<AppSnapshot>("set_per_device_profiles", { enabled });
    } else {
      snapshot.perDeviceProfiles = enabled;
    }
    render();
  });

  // Save custom preset modal
  document.getElementById("save-preset-btn")?.addEventListener("click", () => {
    activeModal = "save-preset";
    render();
    window.setTimeout(() => {
      document.getElementById("preset-name-input")?.focus();
    }, 30);
  });

  const confirmSavePreset = async () => {
    const input = document.getElementById("preset-name-input") as HTMLInputElement | null;
    const name = input?.value.trim() ?? "";
    if (!name || !isTauriRuntime()) return;
    try {
      snapshot = await invoke<AppSnapshot>("save_custom_preset", { name });
      activeModal = "none";
      render();
    } catch (err) {
      console.error("save_custom_preset error:", err);
    }
  };
  document.getElementById("confirm-save-preset-btn")?.addEventListener("click", confirmSavePreset);
  document.getElementById("preset-name-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void confirmSavePreset();
  });

  // APO streamamp.txt preview modal
  document.getElementById("open-preview-btn")?.addEventListener("click", async () => {
    if (isTauriRuntime()) {
      apoPreviewText = await invoke<string>("get_apo_preview");
    } else {
      apoPreviewText = "# Preview available inside StreamAmp desktop runtime";
    }
    activeModal = "apo-preview";
    render();
  });

  // Browser Extension info modal
  document.getElementById("open-ext-modal-btn")?.addEventListener("click", () => {
    activeModal = "extension";
    render();
  });

  // Modal close handlers
  document.querySelectorAll<HTMLElement>("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target === el || el.tagName === "BUTTON") {
        activeModal = "none";
        render();
      }
    });
  });
}

async function bootstrap(): Promise<void> {
  if (isTauriRuntime()) {
    snapshot = await invoke<AppSnapshot>("get_snapshot");

    await listen<AppSnapshot>("state-updated", (event) => {
      // Avoid fighting active slider drag by checking if no local debounced push is pending
      if (syncTimer === null) {
        snapshot = event.payload;
        render();
      }
    });

    await listen<PeakData>("audio-peak", (event) => {
      updatePeakMeterDom(event.payload);
    });
  } else {
    // Fallback preview state when inspected outside Tauri
    snapshot = {
      settings: {
        boostPercent: 160,
        bypassed: false,
        bassBoostDb: 3.0,
        voiceClarity: true,
        eqBands: [2, 3, 1.5, 0, -0.5, 0.5, 2, 3, 2, 1],
        activePresetId: "cinema",
        clippingGuard: true,
        safeCeilingDb: 15,
      },
      language: "tr",
      perDeviceProfiles: true,
      activeDeviceId: "mock-1",
      activeDeviceName: "Speakers (Realtek Audio)",
      devices: [
        { id: "mock-1", name: "Speakers (Realtek Audio)", isDefault: true, kind: "speaker" },
      ],
      builtinPresets: [
        { id: "flat", name: "Flat", builtin: true, boostPercent: 100, bassBoostDb: 0, voiceClarity: false, eqBands: [0,0,0,0,0,0,0,0,0,0] },
        { id: "fps_gaming", name: "FPS Gaming", builtin: true, boostPercent: 150, bassBoostDb: 0, voiceClarity: true, eqBands: [-2,-1.5,-1,0,1,2.5,4.5,5.5,4,2] },
        { id: "cinema", name: "Cinema / Series", builtin: true, boostPercent: 140, bassBoostDb: 3, voiceClarity: true, eqBands: [3.5,4,2.5,0.5,-0.5,1,3,3.5,2,1.5] },
        { id: "deep_bass", name: "Deep Bass", builtin: true, boostPercent: 130, bassBoostDb: 6, voiceClarity: false, eqBands: [6,7,5,2,-1,-0.5,0.5,1.5,2,1.5] },
        { id: "night_mode", name: "Night Mode", builtin: true, boostPercent: 120, bassBoostDb: 0, voiceClarity: true, eqBands: [-5,-4,-2,0.5,2,3,3.5,2,-1.5,-3] },
        { id: "music", name: "Music", builtin: true, boostPercent: 125, bassBoostDb: 2, voiceClarity: false, eqBands: [2.5,3.5,2,0.5,-0.5,0.5,1.5,2.5,3.5,3] },
      ],
      customPresets: [],
      deviceProfileIds: ["mock-1"],
      apoStatus: {
        installed: false,
        configPath: "C:\\Program Files\\EqualizerAPO\\config\\config.txt",
        streamampPath: "C:\\Program Files\\EqualizerAPO\\config\\streamamp.txt",
        includeActive: false,
        writable: false,
        lastWriteMs: 0,
        effectivePreampDb: 3.6,
        guardReductionDb: 0,
        error: null,
      },
    };
  }

  render();

  window.addEventListener("resize", () => {
    const canvas = document.getElementById("eq-curve-canvas") as HTMLCanvasElement | null;
    if (canvas && snapshot) {
      drawEqResponseCurve(canvas, snapshot.settings, latestPeak.master);
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeModal !== "none") {
      activeModal = "none";
      render();
    }
  });
}

void bootstrap();
