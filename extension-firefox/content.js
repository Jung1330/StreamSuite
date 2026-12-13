(() => {
  if (window.__streamDownloaderOverlayInjected) return;
  window.__streamDownloaderOverlayInjected = true;

  const ext = typeof browser !== "undefined" ? browser : chrome;

  let mediaItems = [];
  let dismissed = false;
  let dropdownOpen = false;
  let toastText = "";
  let lang = "tr";
  let enabled = true;
  let hostEl = null;
  let shadow = null;
  let lastUrl = location.href;

  const INSTANT_VIDEO_QUALITIES = [
    {
      label: "2160p (4K) MP4",
      tag: "4K",
      ext: "mp4",
      format_id:
        "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]",
      is_audio_only: false,
    },
    {
      label: "1440p (2K) MP4",
      tag: "2K",
      ext: "mp4",
      format_id:
        "bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]",
      is_audio_only: false,
    },
    {
      label: "1080p Full HD MP4",
      tag: "FHD",
      ext: "mp4",
      format_id:
        "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]",
      is_audio_only: false,
    },
    {
      label: "720p HD MP4",
      tag: "HD",
      ext: "mp4",
      format_id:
        "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]",
      is_audio_only: false,
    },
    {
      label: "480p MP4",
      tag: "SD",
      ext: "mp4",
      format_id:
        "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]",
      is_audio_only: false,
    },
    {
      label: "360p MP4",
      tag: "SD",
      ext: "mp4",
      format_id:
        "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=360]+bestaudio/best[height<=360]",
      is_audio_only: false,
    },
    {
      label: "Sadece Ses (MP3)",
      tag: "MP3",
      ext: "mp3",
      format_id: "bestaudio/best",
      is_audio_only: true,
    },
  ];

  function isVideoPageUrl() {
    const h = location.hostname.toLowerCase();
    const p = location.pathname.toLowerCase();
    return (
      (h.includes("youtube.com") && (p.startsWith("/watch") || p.startsWith("/shorts/"))) ||
      h.includes("youtu.be") ||
      (h.includes("vimeo.com") && /^\/\d+/.test(p)) ||
      (h.includes("twitch.tv") && p.startsWith("/videos/")) ||
      ((h.includes("twitter.com") || h.includes("x.com")) && p.includes("/status/")) ||
      (h.includes("tiktok.com") && p.includes("/video/")) ||
      (h.includes("instagram.com") && p.startsWith("/reel/"))
    );
  }

  function cleanPageTitle() {
    return (document.title || "video")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*-\s*YouTube\s*$/i, "")
      .replace(/[<>:"/\\|?*]+/g, "_")
      .trim()
      .slice(0, 90) || "video";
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

  function findMainVideo() {
    const videos = Array.from(document.querySelectorAll("video")).filter((v) => {
      const r = v.getBoundingClientRect();
      return r.width >= 200 && r.height >= 120 && r.bottom > 0 && r.top < window.innerHeight;
    });
    if (videos.length === 0) return null;
    videos.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    return videos[0];
  }

  function scanDomVideos() {
    const mainVideo = findMainVideo();
    if (!mainVideo) return;

    const candidates = [];
    if (mainVideo.currentSrc && /^https?:\/\//i.test(mainVideo.currentSrc)) {
      candidates.push(mainVideo.currentSrc);
    }
    mainVideo.querySelectorAll("source[src]").forEach((s) => {
      if (/^https?:\/\//i.test(s.src)) candidates.push(s.src);
    });

    let added = false;
    for (const url of candidates) {
      if (!mediaItems.some((m) => m.url === url)) {
        const name =
          url.split("?")[0].split("#")[0].split("/").pop() ||
          `${cleanPageTitle()}.mp4`;
        mediaItems.unshift({
          url,
          filename: name,
          type: url.toLowerCase().includes(".webm") ? "WEBM" : "MP4",
          size: 0,
          referrer: location.href,
        });
        added = true;
      }
    }

    if (added) render();
    else if (hostEl) positionNearVideo();
  }

  function ensureHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return;
    hostEl = document.createElement("div");
    hostEl.id = "streamdownloader-video-bar";
    hostEl.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;pointer-events:none;font-family:Inter,'Segoe UI',system-ui,sans-serif;";
    shadow = hostEl.attachShadow({ mode: "open" });
    document.documentElement.appendChild(hostEl);
  }

  function positionNearVideo() {
    if (!hostEl) return;
    const vid = findMainVideo();
    if (vid) {
      const rect = vid.getBoundingClientRect();
      const top = Math.max(10, Math.min(window.innerHeight - 60, rect.top + 10));
      const right = Math.max(10, window.innerWidth - rect.right + 10);
      hostEl.style.top = `${top}px`;
      hostEl.style.right = `${right}px`;
    } else {
      hostEl.style.top = "16px";
      hostEl.style.right = "16px";
    }
  }

  function showToast(msg) {
    toastText = msg;
    render();
    setTimeout(() => {
      toastText = "";
      render();
    }, 2600);
  }

  function sendDownload(item) {
    try {
      const res = ext.runtime.sendMessage({
        type: "SEND_MEDIA",
        url: item.url,
        filename: item.filename,
        referrer: item.referrer || location.href,
        prompt: true,
      });
      if (res && res.catch) res.catch(() => {});
    } catch {}
  }

  function sendInstantQuality(q) {
    dropdownOpen = false;
    const filename = `${cleanPageTitle()} [${q.tag}].${q.ext}`;
    showToast(
      lang === "en"
        ? `Sending: ${q.label}`
        : `Gönderiliyor: ${q.label}`
    );
    try {
      const res = ext.runtime.sendMessage({
        type: "SEND_MEDIA",
        url: location.href,
        filename,
        referrer: location.href,
        format_id: q.format_id,
        is_audio_only: q.is_audio_only,
        prompt: true,
      });
      if (res && res.catch) res.catch(() => {});
    } catch {}
  }

  function render() {
    const onVideoPage = isVideoPageUrl();
    if (!enabled || dismissed || (!onVideoPage && mediaItems.length === 0)) {
      if (hostEl) hostEl.remove();
      hostEl = null;
      shadow = null;
      return;
    }

    ensureHost();
    positionNearVideo();

    const first = mediaItems[0];
    const mainLabel =
      toastText ||
      (lang === "en" ? "Download this video" : "Bu videoyu indir");
    const metaText = toastText
      ? "✓"
      : onVideoPage
      ? "1080p / 720p / MP3 ▾"
      : first
      ? [first.type, formatSize(first.size)].filter(Boolean).join(" • ")
      : "";

    shadow.innerHTML = `
      <style>
        .wrap { pointer-events: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
        .pill {
          display: inline-flex; align-items: center; gap: 8px;
          background: rgba(13, 16, 23, 0.94);
          color: #f8fafc;
          border: 1px solid ${toastText ? "rgba(52, 211, 153, 0.7)" : "rgba(56, 189, 248, 0.55)"};
          border-radius: 10px;
          padding: 7px 11px;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55), 0 0 18px rgba(14, 165, 233, 0.28);
          backdrop-filter: blur(10px);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: transform 0.15s ease, border-color 0.15s ease;
        }
        .pill:hover { border-color: #38bdf8; transform: translateY(-1px); }
        .icon {
          width: 20px; height: 20px; border-radius: 6px;
          background: linear-gradient(135deg, #0ea5e9, #2563eb);
          display: inline-flex; align-items: center; justify-content: center;
          color: #fff; font-size: 12px; flex-shrink: 0;
        }
        .meta { font-size: 10px; color: #38bdf8; font-weight: 600; background: rgba(56,189,248,0.16); padding: 2px 6px; border-radius: 5px; }
        .close {
          background: transparent; border: none; color: #94a3b8;
          font-size: 14px; line-height: 1; padding: 0 2px; cursor: pointer;
        }
        .close:hover { color: #f8fafc; }
        .menu {
          width: 245px; max-height: 290px; overflow-y: auto;
          background: rgba(13, 16, 23, 0.97);
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 11px;
          padding: 6px;
          box-shadow: 0 14px 36px rgba(0,0,0,0.65);
          display: flex; flex-direction: column; gap: 4px;
        }
        .row {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 8px 10px; border-radius: 8px; cursor: pointer;
          background: rgba(255,255,255,0.03);
          border: 1px solid transparent;
          color: #f1f5f9; font-size: 12px; font-weight: 500; text-align: left;
        }
        .row:hover { background: rgba(56,189,248,0.18); border-color: rgba(56,189,248,0.4); color: #fff; }
        .fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
      </style>
      <div class="wrap">
        <div class="pill" id="sdMainBtn">
          <span class="icon">⬇</span>
          <span>${mainLabel}</span>
          ${metaText ? `<span class="meta">${metaText}</span>` : ""}
          ${!onVideoPage && mediaItems.length > 1 ? `<span class="meta">+${mediaItems.length - 1}</span>` : ""}
          <button class="close" id="sdCloseBtn" title="Close">×</button>
        </div>
        ${
          dropdownOpen && onVideoPage
            ? `<div class="menu" id="sdMenu">
                ${INSTANT_VIDEO_QUALITIES.map(
                  (q, idx) => `
                  <button class="row" data-qidx="${idx}">
                    <span class="fname">${q.is_audio_only ? "🎵" : "🎬"} ${q.label}</span>
                    <span class="meta">${q.tag}</span>
                  </button>`
                ).join("")}
              </div>`
            : dropdownOpen && !onVideoPage && mediaItems.length > 1
            ? `<div class="menu" id="sdMenu">
                ${mediaItems
                  .map(
                    (m, idx) => `
                  <button class="row" data-idx="${idx}">
                    <span class="fname" title="${m.filename}">${m.filename}</span>
                    <span class="meta">${[m.type, formatSize(m.size)].filter(Boolean).join(" • ")}</span>
                  </button>`
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>
    `;

    shadow.getElementById("sdCloseBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      dismissed = true;
      render();
    });

    shadow.getElementById("sdMainBtn").addEventListener("click", () => {
      if (onVideoPage) {
        dropdownOpen = !dropdownOpen;
        render();
        return;
      }
      if (mediaItems.length === 1) {
        sendDownload(mediaItems[0]);
      } else {
        dropdownOpen = !dropdownOpen;
        render();
      }
    });

    if (dropdownOpen && onVideoPage) {
      shadow.querySelectorAll(".row[data-qidx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-qidx"));
          if (INSTANT_VIDEO_QUALITIES[idx]) {
            sendInstantQuality(INSTANT_VIDEO_QUALITIES[idx]);
          }
        });
      });
    } else if (dropdownOpen && !onVideoPage) {
      shadow.querySelectorAll(".row[data-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-idx"));
          if (mediaItems[idx]) {
            sendDownload(mediaItems[idx]);
            dropdownOpen = false;
            render();
          }
        });
      });
    }
  }

  async function syncFromBackground() {
    try {
      const res = await ext.runtime.sendMessage({ type: "GET_TAB_MEDIA" });
      if (!res) return;
      enabled = res.enabled !== false;
      if (res.lang) lang = res.lang;
      if (Array.isArray(res.media) && res.media.length > 0) {
        mediaItems = res.media;
        render();
      }
    } catch {}
  }

  ext.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "MEDIA_DETECTED") {
      mediaItems = msg.media || [];
      if (msg.lang) lang = msg.lang;
      if (mediaItems.length > 0) {
        render();
      }
    }
  });

  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      dismissed = false;
      dropdownOpen = false;
      mediaItems = [];
      render();
    }
    syncFromBackground();
    scanDomVideos();
    if (isVideoPageUrl() && !dismissed && !hostEl) {
      render();
    }
  }, 1500);

  window.addEventListener("scroll", positionNearVideo, { passive: true });
  window.addEventListener("resize", positionNearVideo, { passive: true });

  syncFromBackground();
  scanDomVideos();
  if (isVideoPageUrl()) render();
})();
