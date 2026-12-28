const ext = typeof browser !== "undefined" ? browser : chrome;
const actionApi = ext.action || ext.browserAction;
const API_BASE = "http://127.0.0.1:45990";
const NATIVE_HOST = "com.streamdownloader.host";

let extensionRegistered = false;
let launchInFlight = null;
let lastLaunchAttemptMs = 0;
let bypassUntilMs = 0;

const DEFAULT_CONFIG = {
  enabled: true,
  showVideoBar: true,
  autoLaunchApp: true,
  minSizeBytes: 1024 * 1024, // 1 MB
  excludedDomains: [],
  lang: "tr",
};

const MONITORED_EXTENSIONS = new Set([
  "exe", "msi", "msix", "zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso",
  "mp4", "mkv", "webm", "avi", "mov", "flv", "m4v", "m3u8",
  "mp3", "flac", "wav", "aac", "ogg", "m4a",
  "pdf", "apk", "dmg", "deb", "rpm", "bin", "img", "cab", "nsp", "xci",
  "safetensors", "gguf", "onnx", "pt", "ckpt", "torrent",
]);

// Small text/web exports that should not be hijacked when size is unknown & threshold > 0
const IGNORED_UNKNOWN_SIZE_EXTS = new Set([
  "html", "htm", "mhtml", "json", "csv", "txt", "log", "svg", "ico",
  "xml", "css", "js", "ts", "md", "yaml", "yml", "ini", "cfg",
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif",
]);

const MEDIA_EXTENSIONS = /\.(mp4|webm|mkv|m3u8)(\?|#|$)/i;

const MEDIA_CONTENT_TYPES = [
  "video/mp4",
  "video/webm",
  "video/x-matroska",
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
];

const DRM_SKIP_DOMAINS = [
  "netflix.com",
  "nflxvideo.net",
  "disneyplus.com",
  "primevideo.com",
  "amazon.com",
  "aiv-cdn.net",
  "spotify.com",
  "hulu.com",
  "max.com",
  "hbomax.com",
  "tv.apple.com",
  "peacocktv.com",
  "paramountplus.com",
  "crunchyroll.com",
  "dazn.com",
  "exxen.com",
  "blutv.com",
  "gain.tv",
  "todtv.com.tr",
];

const YT_ITAG_LABELS = {
  "18": "MP4 360p (Video+Ses)",
  "22": "MP4 720p (Video+Ses)",
  "137": "MP4 1080p",
  "136": "MP4 720p",
  "135": "MP4 480p",
  "134": "MP4 360p",
  "140": "M4A Ses",
  "251": "WEBM Ses",
  "248": "WEBM 1080p",
  "247": "WEBM 720p",
  "313": "WEBM 4K",
  "399": "MP4 1080p AV1",
  "401": "MP4 4K AV1",
};

// Per-tab detected open media map: tabId -> Map<key, MediaEntry>
const tabMedia = new Map();

async function getConfig() {
  try {
    const stored = await ext.storage.local.get(DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG, ...(stored || {}) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function getHostname(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isDomainMatched(hostname, list) {
  if (!hostname || !Array.isArray(list)) return false;
  return list.some((d) => {
    const clean = String(d || "").trim().toLowerCase().replace(/^www\./, "");
    const h = hostname.replace(/^www\./, "");
    return clean && (h === clean || h.endsWith("." + clean));
  });
}

function isDrmPlatform(urlStr) {
  const host = getHostname(urlStr);
  if (isDomainMatched(host, DRM_SKIP_DOMAINS)) return true;
  const lower = urlStr.toLowerCase();
  return (
    lower.includes("widevine") ||
    lower.includes("playready") ||
    lower.includes("fairplay")
  );
}

function getExtension(urlOrFilename) {
  if (!urlOrFilename) return "";
  try {
    const clean = urlOrFilename.split("?")[0].split("#")[0];
    const lastSeg = clean.split(/[/\\]/).pop() || "";
    const parts = lastSeg.split(".");
    if (parts.length < 2) return "";
    return parts[parts.length - 1].toLowerCase();
  } catch {
    return "";
  }
}

function showNotification(message) {
  try {
    const p = ext.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "StreamDownloader",
      message,
    });
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {}
}

function registerChromeExtensionId() {
  if (extensionRegistered || !ext.runtime?.id || typeof browser !== "undefined") return;
  fetch(`${API_BASE}/api/register-extension`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ extension_id: ext.runtime.id }),
  })
    .then((r) => {
      if (r.ok) extensionRegistered = true;
    })
    .catch(() => {});
}

async function checkAppHealth(timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/health`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) return { online: false };
    const data = await res.json();
    registerChromeExtensionId();
    return { online: true, data };
  } catch {
    return { online: false };
  } finally {
    clearTimeout(timer);
  }
}

async function focusDesktopApp() {
  try {
    await fetch(`${API_BASE}/api/focus`, { method: "POST" });
    return true;
  } catch {
    return false;
  }
}

async function launchDesktopApp() {
  if (!ext.runtime?.sendNativeMessage) return false;
  try {
    await new Promise((resolve, reject) => {
      try {
        const res = ext.runtime.sendNativeMessage(
          NATIVE_HOST,
          { action: "launch" },
          (reply) => {
            if (ext.runtime?.lastError) reject(ext.runtime.lastError);
            else resolve(reply);
          }
        );
        if (res && typeof res.then === "function") {
          res.then(resolve).catch(reject);
        }
      } catch (e) {
        reject(e);
      }
    });
    return true;
  } catch (err) {
    // When native-host.cmd spawns StreamDownloader.exe and exits immediately,
    // Chrome/Firefox report "Native host has exited" — that means it DID launch.
    const msg = String(err?.message || err || "").toLowerCase();
    if (
      msg.includes("not found") ||
      msg.includes("forbidden") ||
      msg.includes("not allowed") ||
      msg.includes("specified native messaging host")
    ) {
      return false;
    }
    return true;
  }
}

async function triggerProtocolLaunch() {
  try {
    const tab = await ext.tabs.create({
      url: "streamdownloader://launch",
      active: false,
    });
    if (tab?.id !== undefined) {
      setTimeout(() => {
        try {
          const p = ext.tabs.remove(tab.id);
          if (p && p.catch) p.catch(() => {});
        } catch {}
      }, 3000);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensures StreamDownloader desktop app is running.
 * @param {object} opts
 * @param {boolean} opts.allowProtocolFallback - Only true for explicit user clicks (never auto-intercepts).
 */
async function ensureAppRunning({ allowProtocolFallback = false } = {}) {
  const first = await checkAppHealth(500);
  if (first.online) return true;

  const cfg = await getConfig();
  if (!cfg.autoLaunchApp && !allowProtocolFallback) {
    return false;
  }

  // Single-flight lock: never spawn duplicates
  if (launchInFlight) {
    return launchInFlight;
  }

  // Cooldown guard: never attempt a fresh OS launch more than once per 12 seconds
  const now = Date.now();
  if (now - lastLaunchAttemptMs < 12000) {
    const retry = await checkAppHealth(500);
    return retry.online;
  }
  lastLaunchAttemptMs = now;

  launchInFlight = (async () => {
    try {
      // 1) Try silent Native Messaging first (wait up to 5 seconds for cold boot)
      const nativeOk = await launchDesktopApp();
      if (nativeOk) {
        for (let i = 0; i < 16; i++) {
          await new Promise((r) => setTimeout(r, 300));
          const h = await checkAppHealth(400);
          if (h.online) return true;
        }
      }

      // 2) Protocol fallback only when explicitly requested by user action
      if (allowProtocolFallback) {
        await triggerProtocolLaunch();
        for (let i = 0; i < 18; i++) {
          await new Promise((r) => setTimeout(r, 400));
          const h = await checkAppHealth(400);
          if (h.online) return true;
        }
      }
      return false;
    } finally {
      launchInFlight = null;
    }
  })();

  return launchInFlight;
}

async function getCookieHeader(url, storeId) {
  try {
    const query = storeId ? { url, storeId } : { url };
    const cookies = await ext.cookies.getAll(query);
    if (!cookies || cookies.length === 0) return undefined;
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {
    return undefined;
  }
}

async function sendToStreamDownloader({
  url,
  filename,
  referrer,
  prompt = true,
  format_id,
  is_audio_only,
  storeId,
}) {
  registerChromeExtensionId();
  const cookies = await getCookieHeader(url, storeId);
  const res = await fetch(`${API_BASE}/api/add`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      filename: filename || undefined,
      referrer: referrer || undefined,
      cookies: cookies || undefined,
      user_agent: navigator.userAgent,
      auto_start: true,
      prompt,
      format_id: format_id || undefined,
      is_audio_only: is_audio_only || false,
    }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function grabPageLinksFromTab(tabId, { notify = true } = {}) {
  const cfg = await getConfig();
  if (tabId === undefined || tabId < 0) {
    return { ok: false, count: 0, error: "Invalid tab" };
  }
  let res;
  try {
    res = await ext.tabs.sendMessage(tabId, { type: "COLLECT_PAGE_LINKS" });
  } catch {
    if (notify) {
      showNotification(
        cfg.lang === "en"
          ? "Cannot read links on this page (reload the tab and try again)."
          : "Bu sayfadaki linkler okunamadı (sekmeyi yenileyip tekrar deneyin)."
      );
    }
    return { ok: false, count: 0, error: "Content script unavailable" };
  }

  const links = Array.isArray(res?.links) ? res.links : [];
  if (links.length === 0) {
    if (notify) {
      showNotification(
        cfg.lang === "en"
          ? "No downloadable links found on this page."
          : "Bu sayfada indirilebilir link bulunamadı."
      );
    }
    return { ok: true, count: 0 };
  }

  const ready = await ensureAppRunning({ allowProtocolFallback: true });
  if (!ready) {
    if (notify) {
      showNotification(
        cfg.lang === "en"
          ? "StreamDownloader desktop app could not be launched."
          : "StreamDownloader masaüstü uygulaması açılamadı."
      );
    }
    return { ok: false, count: links.length, error: "App offline" };
  }

  const apiRes = await fetch(`${API_BASE}/api/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ links }),
  });
  if (!apiRes.ok) {
    return { ok: false, count: links.length, error: `HTTP ${apiRes.status}` };
  }
  if (notify) {
    showNotification(
      cfg.lang === "en"
        ? `Sent ${links.length} links to StreamDownloader.`
        : `${links.length} link StreamDownloader'a gönderildi.`
    );
  }
  return { ok: true, count: links.length };
}

// ---------------------------------------------------------------------------
// Context Menu ("StreamDownloader ile İndir" & Link Grabber)
// ---------------------------------------------------------------------------
let menuRebuilding = false;
async function rebuildContextMenu() {
  if (menuRebuilding) return;
  menuRebuilding = true;
  try {
    const cfg = await getConfig();
    const title =
      cfg.lang === "en"
        ? "Download with StreamDownloader"
        : "StreamDownloader ile İndir";

    await new Promise((resolve) => {
      try {
        const res = ext.contextMenus.removeAll(() => {
          void ext.runtime?.lastError;
          resolve();
        });
        if (res && typeof res.then === "function") {
          res.then(resolve).catch(resolve);
        }
      } catch {
        resolve();
      }
    });

    try {
      ext.contextMenus.create(
        {
          id: "sd-download",
          title,
          contexts: ["link", "image", "video", "audio"],
        },
        () => {
          void ext.runtime?.lastError;
        }
      );
      ext.contextMenus.create(
        {
          id: "sd-grab-page",
          title:
            cfg.lang === "en"
              ? "Grab all downloadable links on this page"
              : "Sayfadaki tüm indirilebilir linkleri yakala",
          contexts: ["page", "selection"],
        },
        () => {
          void ext.runtime?.lastError;
        }
      );
    } catch {}
  } finally {
    menuRebuilding = false;
  }
}

ext.runtime.onInstalled.addListener(() => {
  rebuildContextMenu();
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    rebuildContextMenu();
  });
}

ext.storage.onChanged.addListener((changes) => {
  if (changes.lang) {
    rebuildContextMenu();
  }
});

ext.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "sd-grab-page") {
    if (tab?.id !== undefined) {
      await grabPageLinksFromTab(tab.id, { notify: true });
    }
    return;
  }

  if (info.menuItemId !== "sd-download") return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !/^(https?:\/\/|magnet:\?)/i.test(targetUrl)) return;

  const ready = await ensureAppRunning({ allowProtocolFallback: true });
  if (!ready) {
    const cfg = await getConfig();
    showNotification(
      cfg.lang === "en"
        ? "StreamDownloader desktop app could not be launched."
        : "StreamDownloader masaüstü uygulaması açılamadı."
    );
    return;
  }

  try {
    await sendToStreamDownloader({
      url: targetUrl,
      referrer: info.pageUrl || tab?.url,
      prompt: true,
      storeId: tab?.cookieStoreId,
    });
  } catch (err) {
    console.error("Failed to send context menu download:", err);
  }
});

// ---------------------------------------------------------------------------
// Download Interception (downloads.onCreated)
// ---------------------------------------------------------------------------
ext.downloads.onCreated.addListener(async (downloadItem) => {
  try {
    // Alt+Click temporary bypass requested by user
    if (Date.now() < bypassUntilMs) return;

    // Ignore historical / already-completed / interrupted downloads restored on startup
    if (downloadItem.state && downloadItem.state !== "in_progress") return;
    if (downloadItem.startTime) {
      const startedMs = Date.parse(downloadItem.startTime);
      if (Number.isFinite(startedMs) && Date.now() - startedMs > 15000) return;
    }

    const url = downloadItem.finalUrl || downloadItem.url;
    if (!url || !/^https?:\/\//i.test(url)) return;

    const cfg = await getConfig();
    if (!cfg.enabled) return;

    const urlHost = getHostname(url);
    const refHost = getHostname(downloadItem.referrer || "");
    if (
      isDomainMatched(urlHost, cfg.excludedDomains) ||
      isDomainMatched(refHost, cfg.excludedDomains)
    ) {
      return;
    }

    const extName = getExtension(downloadItem.filename || url);
    const fileSize =
      typeof downloadItem.fileSize === "number" && downloadItem.fileSize > 0
        ? downloadItem.fileSize
        : downloadItem.totalBytes > 0
        ? downloadItem.totalBytes
        : -1;

    const unknownSize = fileSize <= 0;
    const matchesSize = fileSize >= cfg.minSizeBytes;
    const matchesExt = MONITORED_EXTENSIONS.has(extName);

    // Avoid hijacking tiny text/image/html exports when size is unknown and threshold > 0
    if (unknownSize && cfg.minSizeBytes > 0 && IGNORED_UNKNOWN_SIZE_EXTS.has(extName)) {
      return;
    }

    if (!unknownSize && !matchesSize && !matchesExt) {
      return;
    }

    // Silent launch only (never pop up protocol confirmation dialog on auto-interception)
    const ready = await ensureAppRunning({ allowProtocolFallback: false });
    if (!ready) {
      return;
    }

    // Cancel & erase browser download safely (never fail if Chrome already finished a tiny file)
    try {
      await ext.downloads.cancel(downloadItem.id);
    } catch {}
    try {
      await ext.downloads.erase({ id: downloadItem.id });
    } catch {}

    let cleanName = "";
    if (downloadItem.filename) {
      cleanName = downloadItem.filename.split(/[/\\]/).pop() || "";
    }

    // Preserve the exact source webpage as referrer for Refresh Link support
    let referrer = downloadItem.referrer || "";
    let storeId;
    if (!referrer) {
      try {
        const tabs = await ext.tabs.query({ active: true, currentWindow: true });
        if (tabs && tabs[0]) {
          storeId = tabs[0].cookieStoreId;
          if (tabs[0].url && /^https?:\/\//i.test(tabs[0].url)) {
            referrer = tabs[0].url;
          }
        }
      } catch {}
    }

    await sendToStreamDownloader({
      url,
      filename: cleanName || undefined,
      referrer: referrer || undefined,
      prompt: true,
      storeId,
    });
  } catch (err) {
    console.error("Download intercept error:", err);
  }
});

// ---------------------------------------------------------------------------
// Open Media Sniffer (YouTube videoplayback + mp4/webm/mkv/m3u8)
// ---------------------------------------------------------------------------
function updateTabBadge(tabId) {
  if (tabId < 0 || !actionApi) return;
  const entries = tabMedia.get(tabId);
  const count = entries ? entries.size : 0;
  try {
    const p1 = actionApi.setBadgeText({ tabId, text: count > 0 ? String(count) : "" });
    if (p1 && p1.catch) p1.catch(() => {});
    if (count > 0) {
      const p2 = actionApi.setBadgeBackgroundColor({ tabId, color: "#000000" });
      if (p2 && p2.catch) p2.catch(() => {});
      if (actionApi.setBadgeTextColor) {
        const p3 = actionApi.setBadgeTextColor({ tabId, color: "#ffffff" });
        if (p3 && p3.catch) p3.catch(() => {});
      }
    }
  } catch {}
}

function parseYouTubePlayback(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.includes("googlevideo.com") || !u.pathname.includes("videoplayback")) {
      return null;
    }
    const mime = u.searchParams.get("mime") || "";
    const itag = u.searchParams.get("itag") || "";
    const clen = parseInt(u.searchParams.get("clen") || "0", 10);

    u.searchParams.delete("range");
    u.searchParams.delete("rn");
    u.searchParams.delete("rbuf");
    u.searchParams.delete("ump");
    u.searchParams.delete("srfvp");

    const isAudio = mime.startsWith("audio/");
    const fileExt = mime.includes("webm") ? "webm" : isAudio ? "m4a" : "mp4";
    const label =
      YT_ITAG_LABELS[itag] ||
      `${fileExt.toUpperCase()}${isAudio ? " Ses" : ""}${itag ? ` #${itag}` : ""}`;

    return {
      cleanUrl: u.toString(),
      dedupeKey: `yt:${itag || mime}`,
      type: label,
      ext: fileExt,
      size: Number.isFinite(clen) ? clen : 0,
    };
  } catch {
    return null;
  }
}

async function recordMedia(tabId, entryKey, entry) {
  if (tabId < 0) return;
  let tab;
  try {
    tab = await ext.tabs.get(tabId);
  } catch {
    return;
  }
  if (!tab || (tab.url && isDrmPlatform(tab.url))) return;

  if (!tabMedia.has(tabId)) {
    tabMedia.set(tabId, new Map());
  }
  const map = tabMedia.get(tabId);
  const isNew = !map.has(entryKey);

  // Refine filename with tab title for YouTube
  if (entry._isYouTube && tab.title) {
    const baseTitle = tab.title
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*-\s*YouTube\s*$/i, "")
      .replace(/[<>:"/\\|?*]+/g, "_")
      .trim()
      .slice(0, 80);
    entry.filename = `${baseTitle || "video"} [${entry.type}].${entry._ext}`;
  }
  entry.referrer = tab.url || entry.referrer || "";

  map.set(entryKey, {
    url: entry.url,
    filename: entry.filename,
    type: entry.type,
    size: entry.size,
    referrer: entry.referrer,
    detectedAt: Date.now(),
  });

  if (map.size > 30) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }

  if (isNew) {
    updateTabBadge(tabId);
    const cfg = await getConfig();
    const tabHost = getHostname(tab.url || "");
    const excluded = isDomainMatched(tabHost, cfg.excludedDomains);
    if (cfg.enabled && cfg.showVideoBar && !excluded) {
      try {
        await ext.tabs.sendMessage(tabId, {
          type: "MEDIA_DETECTED",
          media: Array.from(map.values()).reverse(),
          lang: cfg.lang,
          showVideoBar: cfg.showVideoBar,
          excluded,
        });
      } catch {}
    }
  }
}

// Catch YouTube playback streams immediately on request start
ext.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const ytInfo = parseYouTubePlayback(details.url);
    if (!ytInfo) return;

    recordMedia(details.tabId, ytInfo.dedupeKey, {
      url: ytInfo.cleanUrl,
      filename: `video [${ytInfo.type}].${ytInfo.ext}`,
      type: ytInfo.type,
      size: ytInfo.size,
      referrer: details.originUrl || details.initiator || "",
      _isYouTube: true,
      _ext: ytInfo.ext,
    });
  },
  { urls: ["*://*.googlevideo.com/videoplayback*"] }
);

// Catch open mp4 / webm / mkv / m3u8 streams on all sites
ext.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const url = details.url;
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (isDrmPlatform(url)) return;
    if (url.includes("googlevideo.com/videoplayback")) return;

    const headers = details.responseHeaders || [];
    const ctHeader = headers.find((h) => h.name.toLowerCase() === "content-type");
    const clHeader = headers.find((h) => h.name.toLowerCase() === "content-length");
    const contentType = (ctHeader?.value || "").toLowerCase().split(";")[0].trim();
    const contentLength = clHeader ? parseInt(clHeader.value || "0", 10) : 0;

    const isMediaByExt = MEDIA_EXTENSIONS.test(url);
    const isMediaByCt = MEDIA_CONTENT_TYPES.includes(contentType);
    if (!isMediaByExt && !isMediaByCt) return;

    const isHls =
      url.toLowerCase().includes(".m3u8") ||
      contentType.includes("mpegurl");
    if (!isHls && contentLength > 0 && contentLength < 150 * 1024) {
      return;
    }

    let typeLabel = "VIDEO";
    if (isHls) typeLabel = "HLS";
    else if (url.toLowerCase().includes(".webm") || contentType.includes("webm"))
      typeLabel = "WEBM";
    else if (url.toLowerCase().includes(".mkv") || contentType.includes("matroska"))
      typeLabel = "MKV";
    else if (url.toLowerCase().includes(".mp4") || contentType.includes("mp4"))
      typeLabel = "MP4";

    const cleanName =
      url.split("?")[0].split("#")[0].split("/").pop() ||
      `media.${typeLabel.toLowerCase()}`;
    let filename = cleanName.slice(0, 120);
    try {
      filename = decodeURIComponent(cleanName).slice(0, 120);
    } catch {}

    recordMedia(details.tabId, url, {
      url,
      filename,
      type: typeLabel,
      size: Number.isFinite(contentLength) ? contentLength : 0,
      referrer: details.originUrl || details.initiator || "",
    });
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"]
);

ext.tabs.onRemoved.addListener((tabId) => {
  tabMedia.delete(tabId);
});

ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    tabMedia.delete(tabId);
    updateTabBadge(tabId);
  }
});

// ---------------------------------------------------------------------------
// Message Bridge for Popup & Content Script
// ---------------------------------------------------------------------------
ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handle = async () => {
    if (msg.type === "BYPASS_NEXT_DOWNLOAD") {
      bypassUntilMs = Date.now() + 4000;
      return { ok: true };
    }

    if (msg.type === "LAUNCH_OR_FOCUS_APP") {
      const health = await checkAppHealth(500);
      if (health.online) {
        await focusDesktopApp();
        return { ok: true, online: true };
      }
      const started = await ensureAppRunning({ allowProtocolFallback: true });
      if (started) {
        await focusDesktopApp();
      }
      return { ok: started, online: started };
    }

    if (msg.type === "GRAB_ACTIVE_TAB_LINKS") {
      const tabs = await ext.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs && tabs[0];
      if (!activeTab?.id) return { ok: false, count: 0 };
      return await grabPageLinksFromTab(activeTab.id, { notify: false });
    }

    if (msg.type === "GET_MEDIA_SIZES") {
      try {
        const res = await fetch(
          `${API_BASE}/api/media-formats?url=${encodeURIComponent(msg.url)}`
        );
        if (!res.ok) return { ok: false };
        return await res.json();
      } catch {
        return { ok: false };
      }
    }

    if (msg.type === "GET_TAB_MEDIA") {
      const tabId = sender?.tab?.id ?? -1;
      const tabUrl = sender?.tab?.url || "";
      const cfg = await getConfig();
      const excluded = isDomainMatched(getHostname(tabUrl), cfg.excludedDomains);
      const mediaList =
        tabId >= 0 && tabMedia.has(tabId)
          ? Array.from(tabMedia.get(tabId).values()).reverse()
          : [];
      return {
        enabled: cfg.enabled,
        showVideoBar: cfg.showVideoBar !== false,
        excluded,
        lang: cfg.lang,
        media: mediaList,
      };
    }

    if (msg.type === "GET_STATUS") {
      const health = await checkAppHealth(900);
      const cfg = await getConfig();
      const tabs = await ext.tabs.query({
        active: true,
        currentWindow: true,
      });
      const activeTab = tabs && tabs[0];
      const tabId = activeTab?.id ?? -1;
      const mediaList = tabMedia.has(tabId)
        ? Array.from(tabMedia.get(tabId).values()).reverse()
        : [];
      return {
        health,
        config: cfg,
        currentUrl: activeTab?.url || "",
        currentTitle: activeTab?.title || "",
        currentHost: activeTab?.url ? getHostname(activeTab.url) : "",
        media: mediaList,
      };
    }

    if (msg.type === "SEND_MEDIA") {
      try {
        const ready = await ensureAppRunning({ allowProtocolFallback: true });
        if (!ready) {
          return { ok: false, error: "StreamDownloader app could not be started" };
        }
        const data = await sendToStreamDownloader({
          url: msg.url,
          filename: msg.filename,
          referrer: msg.referrer,
          prompt: msg.prompt !== undefined ? msg.prompt : true,
          format_id: msg.format_id || undefined,
          is_audio_only: msg.is_audio_only || false,
          storeId: sender?.tab?.cookieStoreId,
        });
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }

    if (msg.type === "CLEAR_MEDIA") {
      const tabs = await ext.tabs.query({
        active: true,
        currentWindow: true,
      });
      const activeTab = tabs && tabs[0];
      if (activeTab?.id !== undefined) {
        tabMedia.delete(activeTab.id);
        updateTabBadge(activeTab.id);
      }
      return { ok: true };
    }
    return null;
  };

  const safeHandle = () =>
    handle().catch((err) => ({ ok: false, error: String(err) }));

  if (typeof browser !== "undefined") {
    return safeHandle();
  }
  safeHandle().then(sendResponse);
  return true;
});

// Trigger initial health check to auto-register Chrome/Edge/Brave Native Messaging ID
checkAppHealth(800);
