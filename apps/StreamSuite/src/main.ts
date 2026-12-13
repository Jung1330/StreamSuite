import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

interface SuiteInfo {
  suiteDir: string;
  version: string;
  lastCheckedUnix: number;
  hasExtensionsDir: boolean;
}

interface AppItem {
  id: string;
  name: string;
  category: string;
  icon: string;
  repo: string;
  descTr: string;
  descEn: string;
  notesTr: string;
  notesEn: string;
  hasExtensions: boolean;
  installed: boolean;
  running: boolean;
  installedPath: string | null;
  fileSize: number | null;
  installedVersion: string | null;
  latestVersion: string | null;
  releaseNotes: string | null;
  downloadUrl: string | null;
  releasePageUrl: string;
  updateAvailable: boolean;
}

interface DownloadProgress {
  id: string;
  percent: number;
  downloaded: number;
  total: number;
}

const ICONS: Record<string, string> = {
  shield: '<svg class="ico ico-md" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  audio:  '<svg class="ico ico-md" viewBox="0 0 24 24"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>',
  zap:    '<svg class="ico ico-md" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  clean:  '<svg class="ico ico-md" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  dl:     '<svg class="ico ico-md" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  share:  '<svg class="ico ico-md" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
  bat:    '<svg class="ico ico-md" viewBox="0 0 24 24"><rect x="1" y="6" width="18" height="12" rx="2"/><line x1="23" y1="13" x2="23" y2="11"/></svg>',
  sub:    '<svg class="ico ico-md" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  sword:  '<svg class="ico ico-md" viewBox="0 0 24 24"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/></svg>',
  disk:   '<svg class="ico ico-md" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
  pdf:    '<svg class="ico ico-md" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  tr:     '<svg class="ico ico-md" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  phone:  '<svg class="ico ico-md" viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
  film:   '<svg class="ico ico-md" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',
};

const ACCENTS: Record<string, [string, string, string, string]> = {
  blue:    ["#60cdff", "#7dd6ff", "#000000", "rgba(96,205,255,0.14)"],
  crimson: ["#f43f5e", "#fb7185", "#ffffff", "rgba(244,63,94,0.16)"],
  emerald: ["#6ccb5f", "#86d97b", "#000000", "rgba(108,203,95,0.15)"],
  violet:  ["#c084fc", "#d8b4fe", "#000000", "rgba(192,132,252,0.16)"],
  gold:    ["#fbbf24", "#fcd34d", "#000000", "rgba(251,191,36,0.16)"],
};

const TITLES: Record<string, [string, string]> = {
  all: ["Tüm Uygulamalar", "All Applications"],
  pc: ["PC Araçları", "PC Tools"],
  android: ["Android & Mobil", "Android & Mobile"],
  other: ["Diğer Projeler", "Other Projects"],
  installed: ["Kurulu Uygulamalar", "Installed Apps"],
  running: ["Çalışan Uygulamalar", "Running Apps"],
  updates: ["Güncelleme Bekleyenler", "Available Updates"],
};

const I18N: Record<string, Record<string, string>> = {
  tr: {
    cat: "Kategoriler", all: "Tümü", pc: "PC Araçları", android: "Android", other: "Diğer",
    status: "Durum", installed: "Kurulu", running: "Çalışanlar", updates: "Güncelleme Var",
    check: "Güncellemeleri Denetle", search: "Uygulama ara...",
    sub: "Tek klasörde portable yönetim · GitHub Releases senkronizasyonu",
  },
  en: {
    cat: "Categories", all: "All", pc: "PC Tools", android: "Android", other: "Other",
    status: "Status", installed: "Installed", running: "Running", updates: "Updates",
    check: "Check Updates", search: "Search apps...",
    sub: "Single-folder portable manager · GitHub Releases sync",
  },
};

let apps: AppItem[] = [];
let suiteDir = "";
let lang: "tr" | "en" = (localStorage.getItem("ss_lang") as "tr" | "en") || "tr";
let cat = "all";
let viewMode: "grid" | "list" = (localStorage.getItem("ss_view") as "grid" | "list") || "grid";
const busyDownloads = new Map<string, number>();

const appWindow = getCurrentWindow();

function fmtSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

let toastTimer: number | undefined;
function toast(msg: string) {
  const el = document.getElementById("toast")!;
  el.textContent = msg;
  el.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("show"), 2600);
}

function applyAccent(key: string) {
  const cfg = ACCENTS[key] || ACCENTS.blue;
  const r = document.documentElement.style;
  r.setProperty("--accent", cfg[0]);
  r.setProperty("--accent-hover", cfg[1]);
  r.setProperty("--accent-text", cfg[2]);
  r.setProperty("--accent-soft", cfg[3]);
  document.querySelectorAll(".adot").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-accent") === key);
  });
  localStorage.setItem("ss_accent", key);
}

function applyLang() {
  const dict = I18N[lang];
  document.querySelectorAll("[data-i]").forEach((el) => {
    const k = el.getAttribute("data-i")!;
    if (dict[k]) el.textContent = dict[k];
  });
  (document.getElementById("q") as HTMLInputElement).placeholder = dict.search;
  document.getElementById("pageSub")!.textContent = dict.sub;
}

function render() {
  const instCnt = apps.filter((a) => a.installed).length;
  const runCnt = apps.filter((a) => a.running).length;
  const updCnt = apps.filter((a) => a.updateAvailable).length;

  document.getElementById("c-all")!.textContent = String(apps.length);
  document.getElementById("c-pc")!.textContent = String(apps.filter((a) => a.category === "pc").length);
  document.getElementById("c-android")!.textContent = String(apps.filter((a) => a.category === "android").length);
  document.getElementById("c-other")!.textContent = String(apps.filter((a) => a.category === "other").length);
  document.getElementById("c-inst")!.textContent = String(instCnt);
  document.getElementById("c-run")!.textContent = String(runCnt);
  document.getElementById("c-upd")!.textContent = String(updCnt);

  const updBtn = document.getElementById("updAllBtn") as HTMLButtonElement;
  updBtn.style.display = updCnt > 0 ? "inline-flex" : "none";
  updBtn.querySelector("span")!.textContent =
    lang === "tr" ? `Hepsini Güncelle (${updCnt})` : `Update All (${updCnt})`;

  document.getElementById("pageTitle")!.textContent = TITLES[cat][lang === "tr" ? 0 : 1];

  const q = (document.getElementById("q") as HTMLInputElement).value.trim().toLowerCase();
  const filtered = apps.filter((a) => {
    if (cat === "pc" && a.category !== "pc") return false;
    if (cat === "android" && a.category !== "android") return false;
    if (cat === "other" && a.category !== "other") return false;
    if (cat === "installed" && !a.installed) return false;
    if (cat === "running" && !a.running) return false;
    if (cat === "updates" && !a.updateAvailable) return false;
    if (q && !(a.name + " " + a.descTr + " " + a.descEn).toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = document.getElementById("grid")!;
  grid.classList.toggle("list-mode", viewMode === "list");

  grid.innerHTML = filtered
    .map((a) => {
      const pct = busyDownloads.get(a.id);
      const isBusy = pct !== undefined;
      const badge = a.running
        ? `<span class="badge run">● ${lang === "tr" ? "Çalışıyor" : "Running"}</span>`
        : a.updateAvailable
          ? `<span class="badge upd">● ${a.latestVersion ?? ""}</span>`
          : a.installed
            ? `<span class="badge ok">${lang === "tr" ? "Kurulu" : "Installed"}</span>`
            : `<span class="badge no">${lang === "tr" ? "Kurulu Değil" : "Not Installed"}</span>`;

      let btns = "";
      if (a.category === "android") {
        btns = `<button class="f-btn" data-act="qr" data-id="${a.id}">QR</button>
                <button class="f-btn accent" data-act="download" data-id="${a.id}" ${isBusy ? "disabled" : ""}>${isBusy ? `${pct}%` : "APK"}</button>`;
      } else if (a.category === "other") {
        btns = `<button class="f-btn" data-act="github" data-id="${a.id}">GitHub ↗</button>`;
      } else {
        if (a.updateAvailable) {
          btns += `<button class="f-btn amber" data-act="download" data-id="${a.id}" ${isBusy ? "disabled" : ""}>${isBusy ? `${pct}%` : lang === "tr" ? "Güncelle" : "Update"}</button>`;
        }
        if (!a.installed) {
          btns += `<button class="f-btn accent" data-act="download" data-id="${a.id}" ${isBusy ? "disabled" : ""}>${isBusy ? `${pct}%` : lang === "tr" ? "İndir" : "Install"}</button>`;
        } else if (a.running) {
          btns += `<button class="f-btn danger" data-act="stop" data-id="${a.id}">${lang === "tr" ? "Durdur" : "Stop"}</button>`;
        } else {
          btns += `<button class="f-btn accent" data-act="launch" data-id="${a.id}">${lang === "tr" ? "Aç" : "Launch"}</button>`;
        }
        if (a.hasExtensions) {
          btns += `<button class="f-btn icon-only" data-act="ext" data-id="${a.id}" title="Tarayıcı Uzantıları (Extensions)"><svg class="ico" viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/></svg></button>`;
        }
      }

      const verText = a.installed
        ? `${a.installedVersion ?? "Yerel"}${a.fileSize ? " · " + fmtSize(a.fileSize) : ""}`
        : a.latestVersion ?? "GitHub Release";

      return `
        <div class="f-card ${a.running ? "running-card" : ""}">
          <div class="c-top">
            <div class="c-ico">${ICONS[a.icon] ?? ICONS.shield}</div>
            <div class="c-info">
              <div class="c-row">
                <span class="c-name" data-act="drawer" data-id="${a.id}">${a.name}</span>
                ${badge}
              </div>
              <div class="c-desc">${lang === "tr" ? a.descTr : a.descEn}</div>
            </div>
          </div>
          <div class="pbar ${isBusy ? "show" : ""}">
            <div class="pbar-fill" style="width:${pct ?? 0}%"></div>
          </div>
          <div class="c-foot">
            <span class="c-ver">${verText}</span>
            <div class="c-acts">
              ${btns}
              <button class="f-btn icon-only" data-act="drawer" data-id="${a.id}" title="Detay">⋯</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

async function refreshApps() {
  try {
    apps = await invoke<AppItem[]>("get_apps_status");
    render();
  } catch (e) {
    toast(String(e));
  }
}

async function handleDownload(id: string) {
  if (busyDownloads.has(id)) return;
  busyDownloads.set(id, 5);
  render();
  try {
    apps = await invoke<AppItem[]>("download_app", { id });
    busyDownloads.delete(id);
    render();
    const item = apps.find((x) => x.id === id);
    toast(lang === "tr" ? `${item?.name ?? id} indirildi!` : `${item?.name ?? id} downloaded!`);
  } catch (e) {
    busyDownloads.delete(id);
    render();
    toast(String(e));
  }
}

async function handleCheckUpdates() {
  const ico = document.getElementById("chkIco")!;
  ico.classList.add("spin");
  try {
    apps = await invoke<AppItem[]>("check_updates");
    render();
    const u = apps.filter((a) => a.updateAvailable).length;
    toast(
      lang === "tr"
        ? `GitHub Releases denetlendi${u > 0 ? ` · ${u} güncelleme var` : " · Güncel"}`
        : `GitHub Releases checked${u > 0 ? ` · ${u} updates` : " · Up to date"}`
    );
  } catch (e) {
    toast(String(e));
  } finally {
    ico.classList.remove("spin");
  }
}

function openDrawer(id: string) {
  const a = apps.find((x) => x.id === id);
  if (!a) return;
  const drawer = document.getElementById("drawer")!;
  const notes = a.releaseNotes || (lang === "tr" ? a.notesTr : a.notesEn);
  const pathText = a.installedPath ?? `${suiteDir}\\${a.name}.exe`;

  drawer.innerHTML = `
    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="c-ico">${ICONS[a.icon] ?? ICONS.shield}</div>
          <div>
            <div style="font-size:16px;font-weight:600;">${a.name}</div>
            <div style="font-size:12px;color:var(--text-muted);">${a.installedVersion ?? "—"} ${a.latestVersion ? "→ " + a.latestVersion : ""}</div>
          </div>
        </div>
        <button class="f-btn icon-only" id="closeDrawerBtn">✕</button>
      </div>
      <p style="font-size:13px;color:var(--text-sec);line-height:1.5;">${lang === "tr" ? a.descTr : a.descEn}</p>
      <div class="d-box"><strong>${lang === "tr" ? "Notlar" : "Notes"}</strong><br/>${notes.slice(0, 320).replace(/</g, "&lt;")}</div>
      <div class="d-box"><strong>${lang === "tr" ? "Portable Dosya Yolu" : "Portable File Path"}</strong><code>${pathText}</code></div>
      <div class="d-box"><strong>GitHub</strong><code>https://github.com/${a.repo}</code></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:16px;">
      <button class="f-btn" style="flex:1;" id="dRevealBtn">${lang === "tr" ? "Klasörde Göster" : "Reveal"}</button>
      <button class="f-btn" style="flex:1;" id="dGhBtn">GitHub ↗</button>
    </div>
  `;
  document.getElementById("drawerBg")!.classList.add("open");
  document.getElementById("closeDrawerBtn")!.onclick = () => document.getElementById("drawerBg")!.classList.remove("open");
  document.getElementById("dRevealBtn")!.onclick = () => invoke("reveal_app", { id: a.id }).catch((e) => toast(String(e)));
  document.getElementById("dGhBtn")!.onclick = () => invoke("open_external_url", { url: `https://github.com/${a.repo}` }).catch((e) => toast(String(e)));
}

async function openQR(id: string) {
  const a = apps.find((x) => x.id === id);
  if (!a) return;
  const targetUrl = a.downloadUrl || a.releasePageUrl;
  document.getElementById("qrTitle")!.textContent = `${a.name} ${a.latestVersion ?? ""}`;
  document.getElementById("qrUrl")!.textContent = targetUrl;
  try {
    const svg = await invoke<string>("generate_qr_svg", { url: targetUrl });
    document.getElementById("qrSvgWrap")!.innerHTML = svg;
    document.getElementById("qrBg")!.classList.add("open");
  } catch (e) {
    toast(String(e));
  }
}

async function init() {
  applyAccent(localStorage.getItem("ss_accent") || "blue");
  applyLang();

  document.getElementById("vGrid")!.classList.toggle("active", viewMode === "grid");
  document.getElementById("vList")!.classList.toggle("active", viewMode === "list");

  // Native window controls
  document.getElementById("winMin")!.onclick = () => appWindow.minimize();
  document.getElementById("winMax")!.onclick = () => appWindow.toggleMaximize();
  document.getElementById("winClose")!.onclick = () => appWindow.close();

  document.getElementById("openFolderBtn")!.onclick = () => invoke("open_suite_folder").catch((e) => toast(String(e)));
  document.getElementById("langBtn")!.onclick = () => {
    lang = lang === "tr" ? "en" : "tr";
    localStorage.setItem("ss_lang", lang);
    applyLang();
    render();
  };

  document.getElementById("accentDots")!.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".adot");
    if (btn) applyAccent(btn.getAttribute("data-accent") || "blue");
  });

  document.querySelectorAll<HTMLButtonElement>(".nav-btn").forEach((btn) => {
    btn.onclick = () => {
      cat = btn.getAttribute("data-cat") || "all";
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      render();
    };
  });

  document.getElementById("q")!.addEventListener("input", () => render());
  document.getElementById("vGrid")!.onclick = () => {
    viewMode = "grid";
    localStorage.setItem("ss_view", "grid");
    document.getElementById("vGrid")!.classList.add("active");
    document.getElementById("vList")!.classList.remove("active");
    render();
  };
  document.getElementById("vList")!.onclick = () => {
    viewMode = "list";
    localStorage.setItem("ss_view", "list");
    document.getElementById("vList")!.classList.add("active");
    document.getElementById("vGrid")!.classList.remove("active");
    render();
  };

  document.getElementById("checkBtn")!.onclick = () => handleCheckUpdates();
  document.getElementById("updAllBtn")!.onclick = () => {
    apps.filter((a) => a.updateAvailable).forEach((a) => handleDownload(a.id));
  };

  document.getElementById("drawerBg")!.onclick = (e) => {
    if (e.target === e.currentTarget) document.getElementById("drawerBg")!.classList.remove("open");
  };
  document.getElementById("qrBg")!.onclick = (e) => {
    if (e.target === e.currentTarget) document.getElementById("qrBg")!.classList.remove("open");
  };
  document.getElementById("qrCloseBtn")!.onclick = () => document.getElementById("qrBg")!.classList.remove("open");

  document.getElementById("grid")!.addEventListener("click", async (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el) return;
    const act = el.getAttribute("data-act");
    const id = el.getAttribute("data-id") || "";
    if (act === "launch") {
      try {
        const msg = await invoke<string>("launch_app", { id });
        toast(msg);
        window.setTimeout(refreshApps, 700);
      } catch (err) {
        toast(String(err));
      }
    } else if (act === "stop") {
      try {
        const msg = await invoke<string>("stop_app", { id });
        toast(msg);
        window.setTimeout(refreshApps, 400);
      } catch (err) {
        toast(String(err));
      }
    } else if (act === "download") {
      handleDownload(id);
    } else if (act === "drawer") {
      openDrawer(id);
    } else if (act === "qr") {
      openQR(id);
    } else if (act === "ext") {
      invoke("open_extensions_folder").catch((err) => toast(String(err)));
    } else if (act === "github") {
      const a = apps.find((x) => x.id === id);
      if (a) invoke("open_external_url", { url: `https://github.com/${a.repo}` }).catch((err) => toast(String(err)));
    }
  });

  await listen<DownloadProgress>("download-progress", (ev) => {
    busyDownloads.set(ev.payload.id, ev.payload.percent);
    render();
  });

  try {
    const info = await invoke<SuiteInfo>("get_suite_info");
    suiteDir = info.suiteDir;
    document.getElementById("suiteVer")!.textContent = `v${info.version} · Portable`;
    const shortDir = suiteDir.length > 36 ? "..." + suiteDir.slice(-34) : suiteDir;
    document.getElementById("suiteDirLabel")!.textContent = shortDir;
  } catch {
    // ignore
  }

  await refreshApps();
  // Live process state refresh every 4 seconds
  window.setInterval(refreshApps, 4000);
}

init();
