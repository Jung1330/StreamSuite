const ext = typeof browser !== "undefined" ? browser : chrome;

const I18N = {
  tr: {
    connected: "Bağlı",
    offline: "StreamDownloader Kapalı",
    captureTitle: "İndirme Yakalama",
    captureSub: "Tarayıcı indirmelerini StreamDownloader'a yönlendir",
    tabMedia: "Medya",
    tabExclusions: "Hariç Tutulanlar",
    tabSettings: "Ayarlar",
    mediaHint: "Sayfadaki açık medya akışları",
    clear: "Temizle",
    noMedia: "Bu sekmede açık medya (.mp4, .webm, .mkv, .m3u8) algılanmadı.",
    sendBtn: "İndir",
    sentBtn: "Gönderildi",
    excludeSite: "Siteyi Hariç Tut",
    includeSite: "Hariçten Çıkar",
    noExclusions: "Hariç tutulan site yok.",
    remove: "Kaldır",
    minSize: "Minimum Boyut Eşiği",
  },
  en: {
    connected: "Connected",
    offline: "StreamDownloader Offline",
    captureTitle: "Download Interception",
    captureSub: "Redirect browser downloads to StreamDownloader",
    tabMedia: "Media",
    tabExclusions: "Exclusions",
    tabSettings: "Settings",
    mediaHint: "Open media streams on this tab",
    clear: "Clear",
    noMedia: "No open media (.mp4, .webm, .mkv, .m3u8) detected on this tab.",
    sendBtn: "Download",
    sentBtn: "Sent",
    excludeSite: "Exclude Site",
    includeSite: "Re-enable Site",
    noExclusions: "No excluded sites.",
    remove: "Remove",
    minSize: "Minimum Size Threshold",
  },
};

let state = {
  online: false,
  config: { enabled: true, minSizeBytes: 1048576, excludedDomains: [], lang: "tr" },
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

function applyTranslations() {
  document.getElementById("langBtn").textContent = state.config.lang.toUpperCase();
  document.getElementById("captureTitle").textContent = t("captureTitle");
  document.getElementById("captureSub").textContent = t("captureSub");
  document.getElementById("tabMediaLabel").textContent = t("tabMedia");
  document.getElementById("tabExclusionsLabel").textContent = t("tabExclusions");
  document.getElementById("tabSettingsLabel").textContent = t("tabSettings");
  document.getElementById("mediaHint").textContent = t("mediaHint");
  document.getElementById("clearMediaBtn").textContent = t("clear");
  document.getElementById("minSizeLabel").textContent = t("minSize");
}

function renderStatus(health) {
  const dot = document.getElementById("statusDot");
  const txt = document.getElementById("statusText");
  state.online = !!health?.online;

  if (state.online) {
    dot.className = "dot online";
    const active = health.data?.active_downloads ?? 0;
    const speed = health.data?.total_speed_bps ?? 0;
    const speedTxt = speed > 0 ? ` • ${formatSize(speed)}/s` : "";
    txt.textContent = `${t("connected")} (${active})${speedTxt}`;
  } else {
    dot.className = "dot offline";
    txt.textContent = t("offline");
  }
}

function renderMedia() {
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
  state.config = res.config;
  state.currentHost = res.currentHost || "";
  state.media = res.media || [];

  applyTranslations();
  renderStatus(res.health);
  document.getElementById("enabledToggle").checked = !!state.config.enabled;
  document.getElementById("minSizeSelect").value = String(
    state.config.minSizeBytes ?? 1048576
  );
  renderMedia();
  renderExclusions();
}

// Event Listeners
document.getElementById("enabledToggle").addEventListener("change", async (e) => {
  state.config.enabled = e.target.checked;
  await ext.storage.local.set({ enabled: state.config.enabled });
});

document.getElementById("minSizeSelect").addEventListener("change", async (e) => {
  state.config.minSizeBytes = Number(e.target.value);
  await ext.storage.local.set({ minSizeBytes: state.config.minSizeBytes });
});

document.getElementById("langBtn").addEventListener("click", async () => {
  state.config.lang = state.config.lang === "tr" ? "en" : "tr";
  await ext.storage.local.set({ lang: state.config.lang });
  applyTranslations();
  renderStatus({ online: state.online });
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
