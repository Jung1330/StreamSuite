const ext = typeof browser !== "undefined" ? browser : chrome;
const actionApi = ext.action || ext.browserAction;
const API_BASE = "http://127.0.0.1:45990";
const NATIVE_HOST = "com.streamdownloader.host";
let extensionRegistered = false;
let launchInFlight = null;
let lastLaunchAttemptMs = 0;

const DEFAULT_CONFIG = {
  enabled: true,
  minSizeBytes: 1024 * 1024, // 1 MB
  excludedDomains: [],
  lang: "tr",
};

const MONITORED_EXTENSIONS = new Set([
  "exe", "msi", "msix", "zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso",
  "mp4", "mkv", "webm", "avi", "mov", "flv", "m4v", "m3u8",
  "mp3", "flac", "wav", "aac", "ogg", "m4a",
  "pdf", "apk", "dmg", "deb", "rpm", "bin",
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
    const clean = d.trim().toLowerCase();
    return clean && (hostname === clean || hostname.endsWith("." + clean));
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
    const parts = clean.split(".");
    if (parts.length < 2) return "";
    return parts[parts.length - 1].toLowerCase();
  } catch {
    return "";
  }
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
    // Chrome/Firefox report "Native host has exited" — that means it DID launch!
    const msg = String(err?.message || err || "").toLowerCase();
    if (msg.includes("not found") || msg.includes("forbidden") || msg.includes("not allowed")) {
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
      }, 3500);
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureAppRunning() {
  const first = await checkAppHealth(500);
  if (first.online) return true;

  // Single-flight lock: if a launch is already in progress, wait on the same promise (NEVER spawn duplicates!)
  if (launchInFlight) {
    return launchInFlight;
  }

  // Cooldown guard: never attempt a fresh OS launch more than once per 15 seconds
  const now = Date.now();
  if (now - lastLaunchAttemptMs < 15000) {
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

      // 2) Universal fallback: streamdownloader:// protocol
      await triggerProtocolLaunch();

      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const h = await checkAppHealth(400);
        if (h.online) return true;
      }
      return false;
    } finally {
      launchInFlight = null;
    }
  })();

  return launchInFlight;
}

async function getCookieHeader(url) {
  try {
    const cookies = await ext.cookies.getAll({ url });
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
}) {
  registerChromeExtensionId();
  const cookies = await getCookieHeader(url);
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

// ---------------------------------------------------------------------------
// Context Menu ("StreamDownloader ile İndir")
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
  if (info.menuItemId !== "sd-download") return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;

  const ready = await ensureAppRunning();
  if (!ready) {
    const cfg = await getConfig();
    ext.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "StreamDownloader",
      message:
        cfg.lang === "en"
          ? "StreamDownloader desktop app could not be launched."
          : "StreamDownloader masaüstü uygulaması açılamadı.",
    });
    return;
  }

  try {
    await sendToStreamDownloader({
      url: targetUrl,
      referrer: info.pageUrl || tab?.url,
      prompt: true,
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
    // Ignore historical / already-completed / interrupted downloads restored by browser startup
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

    // Intercept if size >= threshold, OR size is unknown (-1, common on MediaFire/Workupload/Gofile), OR monitored extension
    const unknownSize = fileSize <= 0;
    const matchesSize = fileSize >= cfg.minSizeBytes;
    const matchesExt = MONITORED_EXTENSIONS.has(extName);

    if (!unknownSize && !matchesSize && !matchesExt) {
      return;
    }

    const ready = await ensureAppRunning();
    if (!ready) {
      return;
    }

    await ext.downloads.cancel(downloadItem.id);
    try {
      await ext.downloads.erase({ id: downloadItem.id });
    } catch {}

    let cleanName = "";
    if (downloadItem.filename) {
      cleanName = downloadItem.filename.split(/[/\\]/).pop() || "";
    }

    // Preserve the exact source webpage (e.g. MediaFire/Workupload page) as referrer for Refresh Link!
    let referrer = downloadItem.referrer || "";
    if (!referrer) {
      try {
        const tabs = await ext.tabs.query({ active: true, currentWindow: true });
        if (tabs && tabs[0]?.url && /^https?:\/\//i.test(tabs[0].url)) {
          referrer = tabs[0].url;
        }
      } catch {}
    }

    await sendToStreamDownloader({
      url,
      filename: cleanName || undefined,
      referrer: referrer || undefined,
      prompt: true,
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
      const p2 = actionApi.setBadgeBackgroundColor({ tabId, color: "#0ea5e9" });
      if (p2 && p2.catch) p2.catch(() => {});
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
    if (cfg.enabled) {
      try {
        await ext.tabs.sendMessage(tabId, {
          type: "MEDIA_DETECTED",
          media: Array.from(map.values()).reverse(),
          lang: cfg.lang,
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
    if (msg.type === "GET_TAB_MEDIA") {
      const tabId = sender?.tab?.id ?? -1;
      const cfg = await getConfig();
      const mediaList =
        tabId >= 0 && tabMedia.has(tabId)
          ? Array.from(tabMedia.get(tabId).values()).reverse()
          : [];
      return { enabled: cfg.enabled, lang: cfg.lang, media: mediaList };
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
        currentHost: activeTab?.url ? getHostname(activeTab.url) : "",
        media: mediaList,
      };
    }

    if (msg.type === "SEND_MEDIA") {
      try {
        const ready = await ensureAppRunning();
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

  if (typeof browser !== "undefined") {
    return handle();
  }
  handle().then(sendResponse);
  return true;
});

// Trigger initial health check to auto-register Chrome/Edge/Brave Native Messaging ID
checkAppHealth(800);
