const ext = typeof browser !== "undefined" ? browser : chrome;

const I18N = {
  tr: {
    connected: "Bağlı",
    offline: "Kapalı",
    openApp: "Aç",
    launchApp: "Başlat",
    launching: "Açılıyor...",
    captureTitle: "İndirme Yakalama",
    captureSub: "Tarayıcı indirmelerini StreamDownloader'a yönlendir",
    grabPage: "Sayfadaki Linkleri Yakala",
    grabbing: "Taranıyor...",
    grabbedN: (n) => `${n} link gönderildi`,
    grabNone: "İndirilebilir link bulunamadı",
    grabErr: "Bu sayfada çalıştırılamadı",
    tabMedia: "Medya",
    tabExclusions: "Hariç Tut",
    tabSettings: "Ayarlar",
    videoQuickSub: "Bu sayfadaki videoyu hızlı indir",
    mediaHint: "Sayfadaki açık medya akışları",
    clear: "Temizle",
    noMedia: "Bu sekmede açık medya (.mp4, .webm, .mkv, .m3u8) algılanmadı.",
    sendBtn: "İndir",
    sentBtn: "Gönderildi",
    excludeSite: "Hariç Tut",
    includeSite: "İzin Ver",
    addDomain: "Ekle",
    noExclusions: "Hariç tutulan site yok.",
    remove: "Kaldır",
    minSize: "Minimum Boyut Eşiği",
    videoBarLabel: "Yüzen Video Çubuğu",
    videoBarSub: "Videoların üzerinde indirme çubuğu göster",
    autoLaunchLabel: "Otomatik Başlat",
    autoLaunchSub: "İndirme yakalandığında uygulamayı aç",
    altBypassHint: "Tıkla: Bu indirmeyi tarayıcıda bırak",
  },
  en: {
    connected: "Online",
    offline: "Offline",
    openApp: "Open",
    launchApp: "Launch",
    launching: "Starting...",
    captureTitle: "Download Interception",
    captureSub: "Redirect browser downloads to StreamDownloader",
    grabPage: "Grab All Page Links",
    grabbing: "Scanning...",
    grabbedN: (n) => `Sent ${n} links`,
    grabNone: "No downloadable links found",
    grabErr: "Unavailable on this page",
    tabMedia: "Media",
    tabExclusions: "Exclusions",
    tabSettings: "Settings",
    videoQuickSub: "Quick download video on this page",
    mediaHint: "Open media streams on this tab",
    clear: "Clear",
    noMedia: "No open media (.mp4, .webm, .mkv, .m3u8) detected on this tab.",
    sendBtn: "Download",
    sentBtn: "Sent",
    excludeSite: "Exclude",
    includeSite: "Re-enable",
    addDomain: "Add",
    noExclusions: "No excluded sites.",
    remove: "Remove",
    minSize: "Minimum Size Threshold",
    videoBarLabel: "Floating Video Bar",
    videoBarSub: "Show download overlay over videos",
    autoLaunchLabel: "Auto-Launch App",
    autoLaunchSub: "Launch desktop app when download starts",
    altBypassHint: "Click: Let browser handle this download",
  },
};

let state = {
  health: { online: false, data: null },
  config: {
    enabled: true,
    showVideoBar: true,
    autoLaunchApp: true,
    minSizeBytes: 1048576,
    excludedDomains: [],
    lang: "tr",
  },
  currentUrl: "",
  currentTitle: "",
  currentHost: "",
  media: [],
};

function t(key) {
  const lang = state.config.lang === "en" ? "en" : "tr";
  return I18N[lang][key] || key;
}

function formatSize(bytes) {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function isSupportedVideoUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const h = u.hostname.toLowerCase();
    const p = u.pathname.toLowerCase();
    return (
      (h.includes("youtube.com") && (p.startsWith("/watch") || p.startsWith("/shorts/"))) ||
      h.includes("youtu.be") ||
      (h.includes("vimeo.com") && /^\/\d+/.test(p)) ||
      (h.includes("twitch.tv") && p.startsWith("/videos/")) ||
      ((h.includes("twitter.com") || h.includes("x.com")) && p.includes("/status/")) ||
      (h.includes("tiktok.com") && p.includes("/video/")) ||
      (h.includes("instagram.com") && (p.startsWith("/reel/") || p.startsWith("/p/"))) ||
      (h.includes("dailymotion.com") && p.startsWith("/video/"))
    );
  } catch {
    return false;
  }
}

function applyTranslations() {
  document.getElementById("langBtn").textContent = state.config.lang.toUpperCase();
  document.getElementById("captureTitle").textContent = t("captureTitle");
  document.getElementById("captureSub").textContent = t("captureSub");
  document.getElementById("grabPageLabel").textContent = t("grabPage");
  document.getElementById("tabMediaLabel").textContent = t("tabMedia");
  document.getElementById("tabExclusionsLabel").textContent = t("tabExclusions");
  document.getElementById("tabSettingsLabel").textContent = t("tabSettings");
  document.getElementById("videoQuickSub").textContent = t("videoQuickSub");
  document.getElementById("mediaHint").textContent = t("mediaHint");
  document.getElementById("clearMediaBtn").textContent = t("clear");
  document.getElementById("addDomainBtn").textContent = t("addDomain");
  document.getElementById("minSizeLabel").textContent = t("minSize");
  document.getElementById("videoBarLabel").textContent = t("videoBarLabel");
  document.getElementById("videoBarSub").textContent = t("videoBarSub");
  document.getElementById("autoLaunchLabel").textContent = t("autoLaunchLabel");
  document.getElementById("autoLaunchSub").textContent = t("autoLaunchSub");
  document.getElementById("altBypassHint").textContent = t("altBypassHint");
}

function renderStatus(health) {
  state.health = health || { online: false, data: null };
  const dot = document.getElementById("statusDot");
  const txt = document.getElementById("statusText");
  const appBtn = document.getElementById("appActionBtn");

  if (state.health.online) {
    dot.className = "dot online";
    const active = state.health.data?.active_downloads ?? 0;
    const speed = state.health.data?.total_speed_bps ?? 0;
    const speedTxt = speed > 0 ? ` · ${formatSize(speed)}/s` : "";
    txt.textContent = `${t("connected")} (${active})${speedTxt}`;
    appBtn.textContent = t("openApp");
  } else {
    dot.className = "dot offline";
    txt.textContent = t("offline");
    appBtn.textContent = t("launchApp");
  }
}

function renderVideoQuickCard() {
  const card = document.getElementById("videoQuickCard");
  if (!isSupportedVideoUrl(state.currentUrl)) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  const cleanTitle = (state.currentTitle || "Video")
    .replace(/^\(\d+\)\s*/, "")
    .replace(/\s*-\s*YouTube\s*$/i, "")
    .trim();
  document.getElementById("videoQuickTitle").textContent = cleanTitle || "Video";
}

function renderMedia() {
  renderVideoQuickCard();
  const listEl = document.getElementById("mediaList");
  const countEl = document.getElementById("mediaCount");
  countEl.textContent = String(state.media.length);
  listEl.innerHTML = "";

  if (state.media.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = t("noMedia");
    listEl.appendChild(empty);
    return;
  }

  for (const item of state.media) {
    const row = document.createElement("div");
    row.className = "media-item";

    const info = document.createElement("div");
    info.className = "media-info";

    const name = document.createElement("div");
    name.className = "media-name";
    name.textContent = item.filename || item.url;
    name.title = item.url;

    const meta = document.createElement("div");
    meta.className = "media-meta";
    const pill = document.createElement("span");
    pill.className = "pill";
    pill.textContent = item.type;
    meta.appendChild(pill);
    if (item.size > 0) {
      const sz = document.createElement("span");
      sz.textContent = formatSize(item.size);
      meta.appendChild(sz);
    }

    info.appendChild(name);
    info.appendChild(meta);

    const btn = document.createElement("button");
    btn.className = "btn-primary";
    btn.textContent = t("sendBtn");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const res = await ext.runtime.sendMessage({
        type: "SEND_MEDIA",
        url: item.url,
        filename: item.filename,
        referrer: item.referrer,
      });
      if (res?.ok) {
        btn.textContent = t("sentBtn");
      } else {
        btn.disabled = false;
      }
    });

    row.appendChild(info);
    row.appendChild(btn);
    listEl.appendChild(row);
  }
}

function renderExclusions() {
  const hostEl = document.getElementById("currentSiteHost");
  const toggleBtn = document.getElementById("toggleSiteBtn");
  const listEl = document.getElementById("exclusionList");
  const excluded = state.config.excludedDomains || [];

  hostEl.textContent = state.currentHost || "—";
  const isExcluded =
    !!state.currentHost && excluded.includes(state.currentHost);
  toggleBtn.disabled = !state.currentHost;
  toggleBtn.textContent = isExcluded ? t("includeSite") : t("excludeSite");

  listEl.innerHTML = "";
  if (excluded.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = t("noExclusions");
    listEl.appendChild(empty);
    return;
  }

  for (const domain of excluded) {
    const row = document.createElement("div");
    row.className = "excl-item";

    const label = document.createElement("span");
    label.className = "host-label";
    label.textContent = domain;

    const rm = document.createElement("button");
    rm.className = "btn-danger";
    rm.textContent = t("remove");
    rm.addEventListener("click", async () => {
      const next = (state.config.excludedDomains || []).filter(
        (d) => d !== domain
      );
      state.config.excludedDomains = next;
      await ext.storage.local.set({ excludedDomains: next });
      renderExclusions();
    });

    row.appendChild(label);
    row.appendChild(rm);
    listEl.appendChild(row);
  }
}

async function refresh() {
  const res = await ext.runtime.sendMessage({ type: "GET_STATUS" });
  if (!res) return;
  state.config = { ...state.config, ...(res.config || {}) };
  state.currentUrl = res.currentUrl || "";
  state.currentTitle = res.currentTitle || "";
  state.currentHost = res.currentHost || "";
  state.media = res.media || [];

  applyTranslations();
  renderStatus(res.health);
  document.getElementById("enabledToggle").checked = !!state.config.enabled;
  document.getElementById("videoBarToggle").checked = state.config.showVideoBar !== false;
  document.getElementById("autoLaunchToggle").checked = state.config.autoLaunchApp !== false;
  document.getElementById("minSizeSelect").value = String(
    state.config.minSizeBytes ?? 1048576
  );
  renderMedia();
  renderExclusions();
}

// Event Listeners
document.getElementById("appActionBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  if (!state.health.online) {
    btn.textContent = t("launching");
  }
  const res = await ext.runtime.sendMessage({ type: "LAUNCH_OR_FOCUS_APP" });
  btn.disabled = false;
  if (res?.online) {
    await refresh();
  } else {
    renderStatus(state.health);
  }
});

document.getElementById("grabPageBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const label = document.getElementById("grabPageLabel");
  btn.disabled = true;
  label.textContent = t("grabbing");
  try {
    const res = await ext.runtime.sendMessage({ type: "GRAB_ACTIVE_TAB_LINKS" });
    if (res?.ok && res.count > 0) {
      label.textContent = t("grabbedN")(res.count);
    } else if (res?.ok && res.count === 0) {
      label.textContent = t("grabNone");
    } else {
      label.textContent = t("grabErr");
    }
  } catch {
    label.textContent = t("grabErr");
  }
  setTimeout(() => {
    label.textContent = t("grabPage");
    btn.disabled = false;
  }, 2400);
});

async function sendQuickVideo(isAudioOnly, btn) {
  if (!state.currentUrl) return;
  btn.disabled = true;
  const cleanTitle = (state.currentTitle || "video")
    .replace(/^\(\d+\)\s*/, "")
    .replace(/\s*-\s*YouTube\s*$/i, "")
    .replace(/[<>:"/\\|?*]+/g, "_")
    .trim()
    .slice(0, 90);
  const res = await ext.runtime.sendMessage({
    type: "SEND_MEDIA",
    url: state.currentUrl,
    filename: `${cleanTitle || "video"} [${isAudioOnly ? "MP3" : "FHD"}].${isAudioOnly ? "mp3" : "mp4"}`,
    referrer: state.currentUrl,
    format_id: isAudioOnly
      ? "bestaudio/best"
      : "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]",
    is_audio_only: isAudioOnly,
    prompt: true,
  });
  if (res?.ok) {
    btn.textContent = t("sentBtn");
  } else {
    btn.disabled = false;
  }
}

document.getElementById("quick1080Btn").addEventListener("click", (e) => {
  sendQuickVideo(false, e.currentTarget);
});
document.getElementById("quickMp3Btn").addEventListener("click", (e) => {
  sendQuickVideo(true, e.currentTarget);
});

document.getElementById("enabledToggle").addEventListener("change", async (e) => {
  state.config.enabled = e.target.checked;
  await ext.storage.local.set({ enabled: state.config.enabled });
});

document.getElementById("videoBarToggle").addEventListener("change", async (e) => {
  state.config.showVideoBar = e.target.checked;
  await ext.storage.local.set({ showVideoBar: state.config.showVideoBar });
});

document.getElementById("autoLaunchToggle").addEventListener("change", async (e) => {
  state.config.autoLaunchApp = e.target.checked;
  await ext.storage.local.set({ autoLaunchApp: state.config.autoLaunchApp });
});

document.getElementById("minSizeSelect").addEventListener("change", async (e) => {
  state.config.minSizeBytes = Number(e.target.value);
  await ext.storage.local.set({ minSizeBytes: state.config.minSizeBytes });
});

document.getElementById("langBtn").addEventListener("click", async () => {
  state.config.lang = state.config.lang === "tr" ? "en" : "tr";
  await ext.storage.local.set({ lang: state.config.lang });
  applyTranslations();
  renderStatus(state.health);
  renderMedia();
  renderExclusions();
});

document.getElementById("toggleSiteBtn").addEventListener("click", async () => {
  if (!state.currentHost) return;
  const list = new Set(state.config.excludedDomains || []);
  if (list.has(state.currentHost)) {
    list.delete(state.currentHost);
  } else {
    list.add(state.currentHost);
  }
  state.config.excludedDomains = Array.from(list);
  await ext.storage.local.set({
    excludedDomains: state.config.excludedDomains,
  });
  renderExclusions();
});

document.getElementById("addDomainForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("domainInput");
  const raw = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "");
  if (!raw || !raw.includes(".")) return;
  const list = new Set(state.config.excludedDomains || []);
  list.add(raw);
  state.config.excludedDomains = Array.from(list);
  await ext.storage.local.set({ excludedDomains: state.config.excludedDomains });
  input.value = "";
  renderExclusions();
});

document.getElementById("clearMediaBtn").addEventListener("click", async () => {
  await ext.runtime.sendMessage({ type: "CLEAR_MEDIA" });
  state.media = [];
  renderMedia();
});

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document
      .getElementById(`panel-${btn.dataset.tab}`)
      .classList.add("active");
  });
});

refresh();
