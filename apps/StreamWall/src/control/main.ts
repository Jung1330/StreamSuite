import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import {
  desktopModeLabel,
  getDict,
  getWallpaperDisplayName,
  getWallpaperSubtitle,
  kindLabel,
  pauseReasonLabel,
} from "../shared/i18n";
import type {
  AppSettings,
  BootstrapState,
  EngineStatus,
  FitMode,
  Language,
  LibraryData,
  MonitorInfo,
  WallpaperItem,
} from "../shared/types";
import { createAuroraTemplate } from "../wallpaper/templates/aurora";
import { createClockTemplate } from "../wallpaper/templates/clock";
import { createStarfieldTemplate } from "../wallpaper/templates/starfield";
import type { LiveTemplate } from "../wallpaper/templates/types";
import { icons } from "./icons";

type NavTab = "library" | "monitors" | "performance";
type FilterKind = "all" | "favorites" | "builtin" | "video" | "image" | "html";

const appEl = document.getElementById("app") as HTMLDivElement;

let library: LibraryData = {
  version: 1,
  wallpapers: [],
  assignments: {},
  settings: {
    language: "tr",
    pauseOnFullscreen: true,
    pauseOnMaximized: false,
    pauseOnBattery: true,
    playback: { speed: 1.0, volume: 0.0, muted: true, fit: "cover" },
    minimizeToTray: true,
  },
};

let monitors: MonitorInfo[] = [];
let status: EngineStatus = {
  activeMonitors: [],
  isRunning: false,
  isPaused: false,
  manualPaused: false,
  pauseReason: "none",
  onBattery: false,
  fullscreenDetected: false,
  maximizedDetected: false,
  desktopMode: "idle",
};

let activeTab: NavTab = "library";
let activeFilter: FilterKind = "all";
let searchQuery = "";
let selectedTarget: string = "all"; // "all" or MonitorInfo.id
let dragHovering = false;
let toastTimer: number | null = null;
let toastText = "";
let toastIsError = false;

const activeCardTemplates: LiveTemplate[] = [];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanupCardTemplates(): void {
  while (activeCardTemplates.length > 0) {
    activeCardTemplates.pop()?.destroy();
  }
}

function showToast(message: string, isError = false): void {
  toastText = message;
  toastIsError = isError;
  const toastEl = document.getElementById("toast");
  if (toastEl) {
    toastEl.textContent = message;
    toastEl.className = `toast visible${isError ? " error" : ""}`;
  }
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    const el = document.getElementById("toast");
    if (el) el.classList.remove("visible");
  }, 2800);
}

function getLang(): Language {
  return library.settings.language === "en" ? "en" : "tr";
}

function ensureValidTarget(): void {
  if (selectedTarget === "all") return;
  if (!monitors.some((m) => m.id === selectedTarget)) {
    selectedTarget = monitors[0]?.id ?? "all";
  }
}

function isWallpaperActiveOnTarget(wallpaperId: string): boolean {
  if (!status.isRunning) return false;
  if (selectedTarget === "all") {
    return (
      status.activeMonitors.length > 0 &&
      status.activeMonitors.every((mid) => library.assignments[mid] === wallpaperId)
    );
  }
  return (
    status.activeMonitors.includes(selectedTarget) &&
    library.assignments[selectedTarget] === wallpaperId
  );
}

function filteredWallpapers(): WallpaperItem[] {
  const lang = getLang();
  const q = searchQuery.trim().toLowerCase();
  return library.wallpapers.filter((item) => {
    if (activeFilter === "favorites" && !item.favorite) return false;
    if (activeFilter !== "all" && activeFilter !== "favorites" && item.kind !== activeFilter) {
      return false;
    }
    if (q) {
      const displayName = getWallpaperDisplayName(item, lang).toLowerCase();
      const rawName = item.name.toLowerCase();
      if (!displayName.includes(q) && !rawName.includes(q)) return false;
    }
    return true;
  });
}

function kindIcon(kind: WallpaperItem["kind"]): string {
  switch (kind) {
    case "video":
      return icons.film(12);
    case "image":
      return icons.image(12);
    case "html":
      return icons.code(12);
    case "builtin":
      return icons.spark(12);
  }
}

async function persistSettings(next: AppSettings): Promise<void> {
  try {
    const res = await invoke<BootstrapState>("update_settings", { settings: next });
    library = res.library;
    monitors = res.monitors;
    status = res.status;
    render();
  } catch (err) {
    showToast(getDict(getLang()).toastError(String(err)), true);
  }
}

async function handleImportDialog(): Promise<void> {
  const d = getDict(getLang());
  try {
    const selected = await open({
      title: d.dialogTitle,
      multiple: true,
      filters: [
        {
          name: d.dialogFilterAll,
          extensions: ["mp4", "webm", "mkv", "mov", "gif", "webp", "png", "jpg", "jpeg", "bmp", "avif", "html", "htm"],
        },
        { name: d.dialogFilterVideo, extensions: ["mp4", "webm", "mkv", "mov", "m4v"] },
        { name: d.dialogFilterImage, extensions: ["gif", "webp", "png", "jpg", "jpeg", "bmp", "avif"] },
        { name: d.dialogFilterHtml, extensions: ["html", "htm"] },
      ],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length > 0) {
      await importPaths(paths);
    }
  } catch (err) {
    showToast(d.toastError(String(err)), true);
  }
}

async function importPaths(paths: string[]): Promise<void> {
  const d = getDict(getLang());
  const prevCount = library.wallpapers.length;
  try {
    library = await invoke<LibraryData>("import_wallpaper_files", { paths });
    const delta = Math.max(1, library.wallpapers.length - prevCount);
    render();
    showToast(d.toastImported(delta));
  } catch (err) {
    showToast(d.toastError(String(err)), true);
  }
}

async function handleApplyWallpaper(item: WallpaperItem): Promise<void> {
  const d = getDict(getLang());
  const applyAll = selectedTarget === "all" || monitors.length <= 1;
  const monitorId = applyAll ? null : selectedTarget;
  try {
    const res = await invoke<BootstrapState>("apply_wallpaper", {
      wallpaperId: item.id,
      monitorId,
      applyAll,
    });
    library = res.library;
    monitors = res.monitors;
    status = res.status;
    render();
    showToast(d.toastApplied(getWallpaperDisplayName(item, getLang())));
  } catch (err) {
    showToast(d.toastError(String(err)), true);
  }
}

async function handleStopWallpaper(monitorId: string | null = null): Promise<void> {
  const d = getDict(getLang());
  try {
    const res = await invoke<BootstrapState>("stop_wallpaper", { monitorId });
    library = res.library;
    monitors = res.monitors;
    status = res.status;
    render();
    showToast(d.toastStopped);
  } catch (err) {
    showToast(d.toastError(String(err)), true);
  }
}

async function handleTogglePause(): Promise<void> {
  try {
    status = await invoke<EngineStatus>("toggle_manual_pause");
    render();
  } catch (err) {
    showToast(getDict(getLang()).toastError(String(err)), true);
  }
}

async function handleToggleFavorite(id: string): Promise<void> {
  try {
    library = await invoke<LibraryData>("toggle_favorite", { id });
    render();
  } catch (err) {
    showToast(getDict(getLang()).toastError(String(err)), true);
  }
}

async function handleDeleteWallpaper(id: string): Promise<void> {
  const d = getDict(getLang());
  try {
    library = await invoke<LibraryData>("delete_wallpaper", { id });
    render();
    showToast(d.toastDeleted);
  } catch (err) {
    showToast(d.toastError(String(err)), true);
  }
}

async function handleRefreshMonitors(): Promise<void> {
  try {
    monitors = await invoke<MonitorInfo[]>("refresh_monitors");
    ensureValidTarget();
    render();
  } catch (err) {
    showToast(getDict(getLang()).toastError(String(err)), true);
  }
}

function renderTitlebar(): string {
  const lang = getLang();
  const d = getDict(lang);
  const pillClass = !status.isRunning ? "" : status.isPaused ? "paused" : "running";
  const statusText = pauseReasonLabel(status.isRunning, status.pauseReason, lang);

  return `
    <header class="titlebar" data-tauri-drag-region>
      <div class="titlebar-left" data-tauri-drag-region>
        <div class="titlebar-brand" data-tauri-drag-region>
          ${icons.brand()}
          <span>StreamWall</span>
        </div>
        <div class="titlebar-sep"></div>
        <div class="status-pill ${pillClass}">
          <span class="dot"></span>
          <span>${escapeHtml(statusText)}</span>
          ${status.isRunning && status.isPaused ? `<span class="zero-badge">${escapeHtml(d.zeroGpuBadge)}</span>` : ""}
        </div>
      </div>

      <div class="titlebar-right">
        <div class="lang-switch" role="group" aria-label="Language">
          <button class="lang-btn ${lang === "tr" ? "active" : ""}" data-lang="tr">TR</button>
          <button class="lang-btn ${lang === "en" ? "active" : ""}" data-lang="en">EN</button>
        </div>
        <div class="win-controls">
          <button class="win-btn" id="win-minimize" title="Minimize">${icons.winMinimize()}</button>
          <button class="win-btn" id="win-maximize" title="Maximize">${icons.winMaximize()}</button>
          <button class="win-btn close" id="win-close" title="Close">${icons.winClose()}</button>
        </div>
      </div>
    </header>
  `;
}

function renderSidebar(): string {
  const lang = getLang();
  const d = getDict(lang);
  const statusText = pauseReasonLabel(status.isRunning, status.pauseReason, lang);

  return `
    <aside class="sidebar">
      <nav class="nav-list">
        <button class="nav-item ${activeTab === "library" ? "active" : ""}" data-nav="library">
          ${icons.grid(16)}
          <span>${escapeHtml(d.navLibrary)}</span>
          <span class="nav-badge">${library.wallpapers.length}</span>
        </button>
        <button class="nav-item ${activeTab === "monitors" ? "active" : ""}" data-nav="monitors">
          ${icons.monitor(16)}
          <span>${escapeHtml(d.navMonitors)}</span>
          <span class="nav-badge">${monitors.length}</span>
        </button>
        <button class="nav-item ${activeTab === "performance" ? "active" : ""}" data-nav="performance">
          ${icons.sliders(16)}
          <span>${escapeHtml(d.navPerformance)}</span>
        </button>
      </nav>

      <div class="sidebar-bottom">
        <button class="btn btn-primary btn-full" id="btn-import">
          ${icons.plus(16)}
          <span>${escapeHtml(d.addWallpaper)}</span>
        </button>

        <div class="engine-card">
          <div class="engine-card-head">
            <span>${escapeHtml(d.engineStatusTitle)}</span>
            <strong>${escapeHtml(statusText)}</strong>
          </div>
          <div class="engine-card-actions">
            <button class="btn btn-sm" id="btn-pause-toggle" ${status.isRunning ? "" : "disabled"}>
              ${status.isPaused ? icons.play(13) : icons.pause(13)}
              <span>${escapeHtml(status.isPaused ? d.resume : d.pause)}</span>
            </button>
            <button class="btn btn-sm btn-danger" id="btn-stop-all" ${status.isRunning ? "" : "disabled"}>
              ${icons.stop(13)}
              <span>${escapeHtml(d.stop)}</span>
            </button>
          </div>
        </div>

        <button class="btn sidebar-quit" id="btn-quit">
          ${icons.power(14)}
          <span>${escapeHtml(d.quitApp)}</span>
        </button>
      </div>
    </aside>
  `;
}

function renderCardPreview(item: WallpaperItem): string {
  if (item.kind === "builtin") {
    return `<canvas class="builtin-preview-canvas" data-template="${escapeHtml(item.source)}"></canvas>`;
  }
  if (item.kind === "video" && item.mediaUrl) {
    return `<video class="card-video-preview" src="${escapeHtml(item.mediaUrl)}" muted loop playsinline preload="metadata"></video>`;
  }
  if (item.kind === "image" && item.mediaUrl) {
    return `<img src="${escapeHtml(item.mediaUrl)}" alt="${escapeHtml(item.name)}" loading="lazy" />`;
  }
  return `
    <div class="wp-preview-html">
      ${icons.code(28)}
      <span>${escapeHtml(item.name)}.${escapeHtml(item.extension ?? "html")}</span>
    </div>
  `;
}

function renderLibraryView(): string {
  const lang = getLang();
  const d = getDict(lang);
  const items = filteredWallpapers();

  const monitorChips = `
    <button class="chip ${selectedTarget === "all" ? "active" : ""}" data-target="all">
      ${icons.layers(13)}
      <span>${escapeHtml(d.allMonitors)}</span>
    </button>
    ${monitors
      .map(
        (m) => `
      <button class="chip ${selectedTarget === m.id ? "active" : ""}" data-target="${escapeHtml(m.id)}">
        ${icons.monitor(13)}
        <span>${escapeHtml(d.monitorLabel(m.index))}</span>
        <span class="chip-meta">${m.width}×${m.height}${m.isPrimary ? ` • ${escapeHtml(d.primaryBadge)}` : ""}</span>
      </button>
    `,
      )
      .join("")}
  `;

  const filterDefs: Array<{ id: FilterKind; label: string }> = [
    { id: "all", label: d.filterAll },
    { id: "favorites", label: d.filterFavorites },
    { id: "builtin", label: d.filterBuiltin },
    { id: "video", label: d.filterVideo },
    { id: "image", label: d.filterImage },
    { id: "html", label: d.filterHtml },
  ];

  const cardsHtml =
    items.length === 0
      ? `
        <div class="empty-state">
          ${icons.upload(30)}
          <h3>${escapeHtml(d.noWallpapersTitle)}</h3>
          <p>${escapeHtml(d.noWallpapersDesc)}</p>
        </div>
      `
      : `
        <div class="wallpaper-grid">
          ${items
            .map((item) => {
              const displayName = getWallpaperDisplayName(item, lang);
              const sub = getWallpaperSubtitle(item, lang);
              const active = isWallpaperActiveOnTarget(item.id);
              return `
                <article class="wp-card ${active ? "is-active" : ""}" data-wp-id="${escapeHtml(item.id)}">
                  <div class="wp-preview" data-apply-id="${escapeHtml(item.id)}">
                    ${renderCardPreview(item)}
                    <div class="wp-badges">
                      <span class="kind-badge">
                        ${kindIcon(item.kind)}
                        <span>${escapeHtml(kindLabel(item.kind, lang))}</span>
                      </span>
                      ${
                        active
                          ? `<span class="active-badge">${icons.check(11)}<span>${escapeHtml(d.active)}</span></span>`
                          : ""
                      }
                    </div>
                  </div>
                  <div class="wp-body">
                    <div class="wp-meta">
                      <div class="wp-title" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</div>
                      <div class="wp-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</div>
                    </div>
                    <div class="wp-actions">
                      <button class="btn btn-sm ${active ? "" : "btn-primary"} wp-apply" data-apply-id="${escapeHtml(item.id)}">
                        ${active ? icons.check(13) : icons.play(13)}
                        <span>${escapeHtml(active ? d.active : d.apply)}</span>
                      </button>
                      <button
                        class="icon-btn ${item.favorite ? "fav-active" : ""}"
                        data-fav-id="${escapeHtml(item.id)}"
                        title="${escapeHtml(item.favorite ? d.favoriteRemove : d.favoriteAdd)}"
                      >
                        ${icons.star(item.favorite, 15)}
                      </button>
                      ${
                        item.builtin
                          ? ""
                          : `
                        <button
                          class="icon-btn danger"
                          data-del-id="${escapeHtml(item.id)}"
                          title="${escapeHtml(d.deleteWallpaper)}"
                        >
                          ${icons.trash(14)}
                        </button>
                      `
                      }
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      `;

  return `
    <div class="top-bar">
      <div class="monitor-selector-row">
        <span class="selector-label">${escapeHtml(d.targetMonitor)}:</span>
        ${monitorChips}
      </div>
      <button class="btn btn-sm" id="btn-refresh-monitors" title="${escapeHtml(d.refreshMonitors)}">
        ${icons.refresh(13)}
        <span>${escapeHtml(d.refreshMonitors)}</span>
      </button>
    </div>

    <div class="filter-row">
      <div class="filter-pills">
        ${filterDefs
          .map(
            (f) => `
          <button class="chip ${activeFilter === f.id ? "active" : ""}" data-filter="${f.id}">
            ${escapeHtml(f.label)}
          </button>
        `,
          )
          .join("")}
      </div>
      <div class="search-box">
        ${icons.search(14)}
        <input
          id="search-input"
          class="search-input"
          type="text"
          value="${escapeHtml(searchQuery)}"
          placeholder="${escapeHtml(d.searchPlaceholder)}"
        />
      </div>
    </div>

    ${cardsHtml}
  `;
}

function renderMonitorsView(): string {
  const lang = getLang();
  const d = getDict(lang);

  return `
    <div class="section-header" style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
      <div>
        <h2>${escapeHtml(d.monitorsTitle)}</h2>
        <p>${escapeHtml(d.monitorsSubtitle)}</p>
      </div>
      <button class="btn btn-sm" id="btn-refresh-monitors">
        ${icons.refresh(13)}
        <span>${escapeHtml(d.refreshMonitors)}</span>
      </button>
    </div>

    <div class="monitor-stage">
      ${monitors
        .map((m) => {
          const wpId = library.assignments[m.id];
          const wp = library.wallpapers.find((w) => w.id === wpId);
          const runningHere = status.activeMonitors.includes(m.id);
          return `
            <div class="monitor-diagram-tile ${selectedTarget === m.id ? "selected" : ""}" data-select-mon="${escapeHtml(m.id)}">
              <div class="monitor-diagram-top">
                <span>${escapeHtml(d.monitorLabel(m.index))}</span>
                ${m.isPrimary ? `<span class="primary-tag">${escapeHtml(d.primaryBadge)}</span>` : ""}
              </div>
              <div style="font-size:12px;color:var(--text-secondary);">${m.width} × ${m.height} (${m.x}, ${m.y})</div>
              <div style="font-size:11.5px;color:${runningHere ? "var(--accent)" : "var(--text-muted)"};margin-top:4px;">
                ${runningHere && wp ? escapeHtml(getWallpaperDisplayName(wp, lang)) : escapeHtml(d.noneAssigned)}
              </div>
            </div>
          `;
        })
        .join("")}
    </div>

    <div class="monitor-cards">
      ${monitors
        .map((m) => {
          const wpId = library.assignments[m.id];
          const wp = library.wallpapers.find((w) => w.id === wpId);
          const runningHere = status.activeMonitors.includes(m.id);
          return `
            <div class="monitor-card">
              <div class="monitor-diagram-top">
                <div style="display:flex;align-items:center;gap:8px;">
                  ${icons.monitor(17)}
                  <strong>${escapeHtml(d.monitorLabel(m.index))} (${escapeHtml(m.name)})</strong>
                </div>
                ${m.isPrimary ? `<span class="primary-tag">${escapeHtml(d.primaryBadge)}</span>` : ""}
              </div>
              <div style="font-size:12px;color:var(--text-secondary);">
                ${escapeHtml(d.assignedWallpaper)}:
                <strong style="color:var(--text-primary);margin-left:4px;">
                  ${runningHere && wp ? escapeHtml(getWallpaperDisplayName(wp, lang)) : escapeHtml(d.noneAssigned)}
                </strong>
              </div>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-sm btn-primary" data-pick-mon="${escapeHtml(m.id)}" style="flex:1;">
                  ${icons.grid(13)}
                  <span>${escapeHtml(d.navLibrary)}</span>
                </button>
                <button class="btn btn-sm btn-danger" data-stop-mon="${escapeHtml(m.id)}" ${runningHere ? "" : "disabled"}>
                  ${icons.stop(12)}
                  <span>${escapeHtml(d.stopMonitor)}</span>
                </button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderPerformanceView(): string {
  const lang = getLang();
  const d = getDict(lang);
  const s = library.settings;

  return `
    <div class="section-header">
      <h2>${escapeHtml(d.perfTitle)}</h2>
      <p>${escapeHtml(d.perfSubtitle)}</p>
    </div>

    <div class="settings-stack">
      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-icon">${icons.gamepad(18)}</div>
          <div>
            <div class="setting-title">${escapeHtml(d.pauseFullscreenTitle)}</div>
            <div class="setting-desc">${escapeHtml(d.pauseFullscreenDesc)}</div>
          </div>
        </div>
        <label class="toggle">
          <input type="checkbox" id="toggle-fullscreen" ${s.pauseOnFullscreen ? "checked" : ""} />
          <span class="toggle-track"></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-icon">${icons.maximizeWin(18)}</div>
          <div>
            <div class="setting-title">${escapeHtml(d.pauseMaximizedTitle)}</div>
            <div class="setting-desc">${escapeHtml(d.pauseMaximizedDesc)}</div>
          </div>
        </div>
        <label class="toggle">
          <input type="checkbox" id="toggle-maximized" ${s.pauseOnMaximized ? "checked" : ""} />
          <span class="toggle-track"></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-icon">${icons.battery(18)}</div>
          <div>
            <div class="setting-title">${escapeHtml(d.pauseBatteryTitle)}</div>
            <div class="setting-desc">${escapeHtml(d.pauseBatteryDesc)}</div>
          </div>
        </div>
        <label class="toggle">
          <input type="checkbox" id="toggle-battery" ${s.pauseOnBattery ? "checked" : ""} />
          <span class="toggle-track"></span>
        </label>
      </div>
    </div>

    <div class="section-header">
      <h2>${escapeHtml(d.traySectionTitle)}</h2>
    </div>

    <div class="settings-stack">
      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-icon">${icons.tray(18)}</div>
          <div>
            <div class="setting-title">${escapeHtml(d.minimizeToTrayTitle)}</div>
            <div class="setting-desc">${escapeHtml(d.minimizeToTrayDesc)}</div>
          </div>
        </div>
        <label class="toggle">
          <input type="checkbox" id="toggle-tray" ${s.minimizeToTray ? "checked" : ""} />
          <span class="toggle-track"></span>
        </label>
      </div>
    </div>

    <div class="section-header">
      <h2>${escapeHtml(d.telemetryTitle)}</h2>
    </div>

    <div class="telemetry-grid">
      <div class="telemetry-card">
        <div class="telemetry-label">${escapeHtml(d.telemetryDesktopLayer)}</div>
        <div class="telemetry-value">${escapeHtml(desktopModeLabel(status.desktopMode, lang))}</div>
      </div>
      <div class="telemetry-card">
        <div class="telemetry-label">${escapeHtml(d.telemetryPowerSource)}</div>
        <div class="telemetry-value">${escapeHtml(status.onBattery ? d.powerBattery : d.powerAc)}</div>
      </div>
      <div class="telemetry-card">
        <div class="telemetry-label">${escapeHtml(d.telemetryFullscreen)}</div>
        <div class="telemetry-value">${escapeHtml(status.fullscreenDetected ? d.detectedYes : d.detectedNo)}</div>
      </div>
      <div class="telemetry-card">
        <div class="telemetry-label">${escapeHtml(d.telemetryActiveDisplays)}</div>
        <div class="telemetry-value">${status.activeMonitors.length} / ${monitors.length}</div>
      </div>
    </div>
  `;
}

function renderPlaybackBar(): string {
  const lang = getLang();
  const d = getDict(lang);
  const pb = library.settings.playback;
  const volPercent = Math.round(pb.volume * 100);

  return `
    <footer class="playback-bar">
      <div class="playback-group">
        <div class="slider-control">
          ${icons.gauge(15)}
          <span>${escapeHtml(d.speedLabel)}</span>
          <input id="speed-slider" type="range" min="0.5" max="2.0" step="0.1" value="${pb.speed.toFixed(1)}" />
          <span class="slider-value" id="speed-value">${pb.speed.toFixed(1)}x</span>
        </div>

        <div class="slider-control">
          <button class="icon-btn" id="btn-mute-toggle" title="${escapeHtml(d.mutedLabel)}" style="width:28px;height:28px;">
            ${pb.muted || pb.volume <= 0.001 ? icons.volumeMute(14) : icons.volume(14)}
          </button>
          <span>${escapeHtml(d.volumeLabel)}</span>
          <input id="volume-slider" type="range" min="0" max="100" step="1" value="${pb.muted ? 0 : volPercent}" />
          <span class="slider-value" id="volume-value">${pb.muted ? "0%" : `${volPercent}%`}</span>
        </div>
      </div>

      <div class="playback-group">
        <label class="slider-control">
          <span>${escapeHtml(d.fitModeLabel)}</span>
          <select id="fit-select" class="select-fit">
            <option value="cover" ${pb.fit === "cover" ? "selected" : ""}>${escapeHtml(d.fitCover)}</option>
            <option value="contain" ${pb.fit === "contain" ? "selected" : ""}>${escapeHtml(d.fitContain)}</option>
            <option value="fill" ${pb.fit === "fill" ? "selected" : ""}>${escapeHtml(d.fitFill)}</option>
          </select>
        </label>
      </div>
    </footer>
  `;
}

function mountCardPreviews(): void {
  const lang = getLang();

  // Built-in templates: render crisp static frame immediately, animate live on hover (0% idle CPU)
  document.querySelectorAll<HTMLCanvasElement>(".builtin-preview-canvas").forEach((canvas) => {
    const tplName = canvas.dataset.template;
    const opts = { speed: library.settings.playback.speed, language: lang, previewMode: true };
    let tpl: LiveTemplate;
    if (tplName === "starfield") {
      tpl = createStarfieldTemplate(canvas, opts);
    } else if (tplName === "clock") {
      tpl = createClockTemplate(canvas, opts);
    } else {
      tpl = createAuroraTemplate(canvas, opts);
    }
    activeCardTemplates.push(tpl);

    const card = canvas.closest(".wp-card");
    if (card) {
      card.addEventListener("mouseenter", () => tpl.setPaused(false));
      card.addEventListener("mouseleave", () => tpl.setPaused(true));
    }
  });

  // Video cards: play live muted preview on hover, pause on leave
  document.querySelectorAll<HTMLVideoElement>(".card-video-preview").forEach((video) => {
    const card = video.closest(".wp-card");
    if (!card) return;
    card.addEventListener("mouseenter", () => {
      video.play().catch(() => {});
    });
    card.addEventListener("mouseleave", () => {
      video.pause();
    });
  });
}

function bindEvents(): void {
  const win = getCurrentWindow();

  // Window controls
  document.getElementById("win-minimize")?.addEventListener("click", () => {
    win.minimize().catch(() => {});
  });
  document.getElementById("win-maximize")?.addEventListener("click", () => {
    win.toggleMaximize().catch(() => {});
  });
  document.getElementById("win-close")?.addEventListener("click", () => {
    win.close().catch(() => {});
  });

  // Language switcher
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextLang = btn.dataset.lang as Language;
      if (nextLang !== library.settings.language) {
        persistSettings({ ...library.settings, language: nextLang });
      }
    });
  });

  // Navigation
  document.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.nav as NavTab;
      render();
    });
  });

  // Sidebar controls
  document.getElementById("btn-import")?.addEventListener("click", handleImportDialog);
  document.getElementById("btn-pause-toggle")?.addEventListener("click", handleTogglePause);
  document.getElementById("btn-stop-all")?.addEventListener("click", () => handleStopWallpaper(null));
  document.getElementById("btn-quit")?.addEventListener("click", () => {
    invoke("quit_app").catch(() => {});
  });

  // Refresh monitors
  document.getElementById("btn-refresh-monitors")?.addEventListener("click", handleRefreshMonitors);

  // Target monitor chips
  document.querySelectorAll<HTMLButtonElement>("[data-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedTarget = btn.dataset.target ?? "all";
      render();
    });
  });

  // Filters
  document.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = (btn.dataset.filter as FilterKind) ?? "all";
      render();
    });
  });

  // Search input (preserve focus + caret)
  const searchEl = document.getElementById("search-input") as HTMLInputElement | null;
  if (searchEl) {
    searchEl.addEventListener("input", () => {
      const pos = searchEl.selectionStart ?? searchEl.value.length;
      searchQuery = searchEl.value;
      render();
      const restored = document.getElementById("search-input") as HTMLInputElement | null;
      if (restored) {
        restored.focus();
        restored.setSelectionRange(pos, pos);
      }
    });
  }

  // Wallpaper card actions
  document.querySelectorAll<HTMLElement>("[data-apply-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.dataset.applyId;
      const item = library.wallpapers.find((w) => w.id === id);
      if (item) handleApplyWallpaper(item);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-fav-id]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.favId;
      if (id) handleToggleFavorite(id);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-del-id]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.delId;
      if (id) handleDeleteWallpaper(id);
    });
  });

  // Monitors tab actions
  document.querySelectorAll<HTMLElement>("[data-select-mon]").forEach((el) => {
    el.addEventListener("click", () => {
      selectedTarget = el.dataset.selectMon ?? "all";
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-pick-mon]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedTarget = btn.dataset.pickMon ?? "all";
      activeTab = "library";
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-stop-mon]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mid = btn.dataset.stopMon ?? null;
      handleStopWallpaper(mid);
    });
  });

  // Performance toggles
  const bindToggle = (id: string, key: keyof Pick<AppSettings, "pauseOnFullscreen" | "pauseOnMaximized" | "pauseOnBattery" | "minimizeToTray">) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.addEventListener("change", () => {
      persistSettings({ ...library.settings, [key]: el.checked });
    });
  };
  bindToggle("toggle-fullscreen", "pauseOnFullscreen");
  bindToggle("toggle-maximized", "pauseOnMaximized");
  bindToggle("toggle-battery", "pauseOnBattery");
  bindToggle("toggle-tray", "minimizeToTray");

  // Playback sliders
  const speedSlider = document.getElementById("speed-slider") as HTMLInputElement | null;
  const speedVal = document.getElementById("speed-value");
  if (speedSlider) {
    speedSlider.addEventListener("input", () => {
      if (speedVal) speedVal.textContent = `${Number(speedSlider.value).toFixed(1)}x`;
    });
    speedSlider.addEventListener("change", () => {
      persistSettings({
        ...library.settings,
        playback: { ...library.settings.playback, speed: Number(speedSlider.value) },
      });
    });
  }

  const volSlider = document.getElementById("volume-slider") as HTMLInputElement | null;
  const volVal = document.getElementById("volume-value");
  if (volSlider) {
    volSlider.addEventListener("input", () => {
      if (volVal) volVal.textContent = `${volSlider.value}%`;
    });
    volSlider.addEventListener("change", () => {
      const v = Number(volSlider.value) / 100;
      persistSettings({
        ...library.settings,
        playback: {
          ...library.settings.playback,
          volume: v,
          muted: v <= 0.001,
        },
      });
    });
  }

  document.getElementById("btn-mute-toggle")?.addEventListener("click", () => {
    const currentlyMuted = library.settings.playback.muted || library.settings.playback.volume <= 0.001;
    const nextMuted = !currentlyMuted;
    const nextVolume = !nextMuted && library.settings.playback.volume <= 0.001 ? 0.5 : library.settings.playback.volume;
    persistSettings({
      ...library.settings,
      playback: { ...library.settings.playback, muted: nextMuted, volume: nextVolume },
    });
  });

  const fitSelect = document.getElementById("fit-select") as HTMLSelectElement | null;
  if (fitSelect) {
    fitSelect.addEventListener("change", () => {
      persistSettings({
        ...library.settings,
        playback: { ...library.settings.playback, fit: fitSelect.value as FitMode },
      });
    });
  }
}

function render(): void {
  cleanupCardTemplates();
  const d = getDict(getLang());
  document.documentElement.lang = getLang();

  let mainContent = "";
  if (activeTab === "library") {
    mainContent = renderLibraryView();
  } else if (activeTab === "monitors") {
    mainContent = renderMonitorsView();
  } else {
    mainContent = renderPerformanceView();
  }

  appEl.innerHTML = `
    ${renderTitlebar()}
    <div class="shell">
      ${renderSidebar()}
      <main class="workspace">
        <div class="content-scroll">${mainContent}</div>
        ${renderPlaybackBar()}
      </main>
    </div>

    <div class="drop-overlay ${dragHovering ? "visible" : ""}" id="drop-overlay">
      <div class="drop-box">
        ${icons.upload(34)}
        <h3>${escapeHtml(d.dropOverlayTitle)}</h3>
        <p>${escapeHtml(d.dropOverlaySubtitle)}</p>
      </div>
    </div>

    <div class="toast ${toastIsError ? "error" : ""}" id="toast">${escapeHtml(toastText)}</div>
  `;

  bindEvents();
  if (activeTab === "library") {
    mountCardPreviews();
  }
}

async function init(): Promise<void> {
  try {
    const state = await invoke<BootstrapState>("get_bootstrap_state");
    library = state.library;
    monitors = state.monitors;
    status = state.status;
    selectedTarget = monitors.length > 1 ? monitors[0].id : "all";
  } catch (err) {
    console.error("Bootstrap error:", err);
  }

  render();

  await listen<EngineStatus>("engine-status", (event) => {
    status = event.payload;
    render();
  });

  // Native Tauri v2 Drag & Drop for local video/GIF/image/HTML files
  try {
    await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "over" || event.payload.type === "enter") {
        if (!dragHovering) {
          dragHovering = true;
          document.getElementById("drop-overlay")?.classList.add("visible");
        }
      } else if (event.payload.type === "leave") {
        dragHovering = false;
        document.getElementById("drop-overlay")?.classList.remove("visible");
      } else if (event.payload.type === "drop") {
        dragHovering = false;
        document.getElementById("drop-overlay")?.classList.remove("visible");
        if (event.payload.paths && event.payload.paths.length > 0) {
          importPaths(event.payload.paths);
        }
      }
    });
  } catch (err) {
    console.error("Failed to attach drag-drop listener:", err);
  }
}

init();
