(() => {
  if (window.__streamDownloaderOverlayInjected) return;
  window.__streamDownloaderOverlayInjected = true;

  const ext = typeof browser !== "undefined" ? browser : chrome;

  let mediaItems = [];
  let dismissed = false;
  let dropdownOpen = false;
  let toastText = "";
  let toastIsError = false;
  let toastTimer = null;
  let liveSizes = {};
  let sizesFetchedUrl = "";
  let lang = "tr";
  let enabled = true;
  let showVideoBar = true;
  let excluded = false;
  let hostEl = null;
  let shadow = null;
  let lastUrl = location.href;

  function getInstantQualities() {
    return [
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
        label: lang === "en" ? "Audio Only (MP3)" : "Sadece Ses (MP3)",
        tag: "MP3",
        ext: "mp3",
        format_id: "bestaudio/best",
        is_audio_only: true,
      },
    ];
  }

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
      (h.includes("instagram.com") && (p.startsWith("/reel/") || p.startsWith("/p/"))) ||
      (h.includes("dailymotion.com") && p.startsWith("/video/"))
    );
  }

  function cleanPageTitle() {
    return (
      (document.title || "video")
        .replace(/^\(\d+\)\s*/, "")
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .replace(/[<>:"/\\|?*]+/g, "_")
        .trim()
        .slice(0, 90) || "video"
    );
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
      "position:fixed;top:16px;right:16px;z-index:2147483647;pointer-events:none;font-family:'Segoe UI Variable','Segoe UI',system-ui,-apple-system,sans-serif;";
    shadow = hostEl.attachShadow({ mode: "open" });
    document.documentElement.appendChild(hostEl);
  }

  function positionNearVideo() {
    if (!hostEl) return;
    const vid = findMainVideo();
    if (vid) {
      const rect = vid.getBoundingClientRect();
      const top = Math.max(12, Math.min(window.innerHeight - 64, rect.top + 12));
      const right = Math.max(12, window.innerWidth - rect.right + 12);
      hostEl.style.top = `${top}px`;
      hostEl.style.right = `${right}px`;
    } else {
      hostEl.style.top = "72px";
      hostEl.style.right = "20px";
    }
  }

  function showToast(msg, isError = false) {
    toastText = msg;
    toastIsError = isError;
    render();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastText = "";
      toastIsError = false;
      render();
    }, 2800);
  }

  function sendDownload(item) {
    showToast(lang === "en" ? "Sending..." : "Gönderiliyor...");
    try {
      const res = ext.runtime.sendMessage({
        type: "SEND_MEDIA",
        url: item.url,
        filename: item.filename,
        referrer: item.referrer || location.href,
        prompt: true,
      });
      if (res && typeof res.then === "function") {
        res
          .then((reply) => {
            if (reply && !reply.ok) {
              showToast(
                lang === "en" ? "App offline" : "Uygulama kapalı",
                true
              );
            }
          })
          .catch(() => {});
      }
    } catch {}
  }

  function sendInstantQuality(q) {
    dropdownOpen = false;
    const filename = `${cleanPageTitle()} [${q.tag}].${q.ext}`;
    showToast(
      lang === "en" ? `Sending: ${q.label}` : `Gönderiliyor: ${q.label}`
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
      if (res && typeof res.then === "function") {
        res
          .then((reply) => {
            if (reply && !reply.ok) {
              showToast(
                lang === "en" ? "App offline" : "Uygulama kapalı",
                true
              );
            }
          })
          .catch(() => {});
      }
    } catch {}
  }

  function render() {
    const onVideoPage = isVideoPageUrl();
    const isFullscreen = !!document.fullscreenElement;
    if (
      !enabled ||
      !showVideoBar ||
      excluded ||
      dismissed ||
      isFullscreen ||
      (!onVideoPage && mediaItems.length === 0)
    ) {
      if (hostEl) hostEl.remove();
      hostEl = null;
      shadow = null;
      return;
    }

    ensureHost();
    positionNearVideo();

    const qualities = getInstantQualities();
    const first = mediaItems[0];
    const mainLabel =
      toastText ||
      (lang === "en" ? "Download video" : "Videoyu indir");
    const metaText = toastText
      ? toastIsError
        ? "!"
        : "OK"
      : onVideoPage
      ? "4K / 1080p / MP3"
      : first
      ? [first.type, formatSize(first.size)].filter(Boolean).join(" · ")
      : "";

    const origamiSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter"><path d="M18 5H7l-2 4h11l3 5-3 5H6"/></svg>`;
    const chevronSvg = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="${dropdownOpen ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"}"/></svg>`;

    shadow.innerHTML = `
      <style>
        .wrap { pointer-events: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
        .pill {
          display: inline-flex; align-items: center; gap: 8px;
          background: rgba(8, 8, 8, 0.94);
          backdrop-filter: blur(8px);
          color: #ffffff;
          border: 1px solid ${toastIsError ? "#ef4444" : toastText ? "#ffffff" : "#2a2a2a"};
          border-radius: 6px;
          padding: 6px 10px;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.7);
          font-size: 12px;
          font-weight: 600;
          letter-spacing: -0.01em;
          cursor: pointer;
          user-select: none;
          transition: border-color 0.15s ease, transform 0.12s ease;
        }
        .pill:hover { border-color: #ffffff; }
        .icon {
          width: 18px; height: 18px; border-radius: 4px;
          background: #ffffff;
          display: inline-flex; align-items: center; justify-content: center;
          color: #000000; flex-shrink: 0;
        }
        .meta {
          font-size: 10px; color: #d4d4d4; font-weight: 600;
          background: #141414; border: 1px solid #262626;
          padding: 2px 6px; border-radius: 4px;
          font-family: ui-monospace, Consolas, monospace;
        }
        .chev { color: #a3a3a3; display: inline-flex; align-items: center; }
        .close {
          background: transparent; border: none; color: #737373;
          font-size: 15px; line-height: 1; padding: 0 2px; cursor: pointer;
          margin-left: 2px;
        }
        .close:hover { color: #ffffff; }
        .menu {
          width: 268px; max-height: 300px; overflow-y: auto;
          background: #080808;
          border: 1px solid #2a2a2a;
          border-radius: 7px;
          padding: 5px;
          box-shadow: 0 16px 40px rgba(0,0,0,0.82);
          display: flex; flex-direction: column; gap: 3px;
        }
        .menu-head {
          padding: 4px 8px 6px;
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: #737373;
          border-bottom: 1px solid #1a1a1a;
          margin-bottom: 2px;
          font-family: ui-monospace, Consolas, monospace;
        }
        .row {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 7px 9px; border-radius: 5px; cursor: pointer;
          background: #0e0e0e;
          border: 1px solid transparent;
          color: #e5e5e5; font-size: 12px; font-weight: 500; text-align: left;
          transition: background 0.1s ease, color 0.1s ease;
        }
        .row:hover { background: #ffffff; color: #000000; }
        .row:hover .meta { background: #000000; color: #ffffff; border-color: #000000; }
        .fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
      </style>
      <div class="wrap">
        <div class="pill" id="sdMainBtn">
          <span class="icon">${origamiSvg}</span>
          <span>${escapeHtml(mainLabel)}</span>
          ${metaText ? `<span class="meta">${escapeHtml(metaText)}</span>` : ""}
          ${!onVideoPage && mediaItems.length > 1 ? `<span class="meta">+${mediaItems.length - 1}</span>` : ""}
          ${onVideoPage || mediaItems.length > 1 ? `<span class="chev">${chevronSvg}</span>` : ""}
          <button class="close" id="sdCloseBtn" title="Close">×</button>
        </div>
        ${
          dropdownOpen && onVideoPage
            ? `<div class="menu" id="sdMenu">
                <div class="menu-head">${lang === "en" ? "Select Quality" : "Kalite Seç"}</div>
                ${qualities
                  .map((q, idx) => {
                    const resKey = q.is_audio_only ? "MP3" : q.label.split(" ")[0];
                    const sz = liveSizes[resKey];
                    return `
                  <button class="row" data-qidx="${idx}">
                    <span class="fname">${escapeHtml(q.label)}</span>
                    <span class="meta">${escapeHtml(sz ? `${sz} · ${q.tag}` : q.tag)}</span>
                  </button>`;
                  })
                  .join("")}
              </div>`
            : dropdownOpen && !onVideoPage && mediaItems.length > 1
            ? `<div class="menu" id="sdMenu">
                <div class="menu-head">${lang === "en" ? "Detected Streams" : "Algılanan Akışlar"}</div>
                ${mediaItems
                  .map(
                    (m, idx) => `
                  <button class="row" data-idx="${idx}">
                    <span class="fname" title="${escapeHtml(m.filename)}">${escapeHtml(m.filename)}</span>
                    <span class="meta">${escapeHtml([m.type, formatSize(m.size)].filter(Boolean).join(" · "))}</span>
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
      dropdownOpen = false;
      render();
    });

    shadow.getElementById("sdMainBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      if (onVideoPage) {
        dropdownOpen = !dropdownOpen;
        render();
        if (dropdownOpen && sizesFetchedUrl !== location.href) {
          sizesFetchedUrl = location.href;
          const targetUrl = location.href;
          ext.runtime
            .sendMessage({ type: "GET_MEDIA_SIZES", url: targetUrl })
            .then((res) => {
              if (location.href !== targetUrl) return;
              if (res?.ok && Array.isArray(res.formats)) {
                const map = {};
                res.formats.forEach((f) => {
                  if (f.filesize > 0) {
                    map[f.is_audio_only ? "MP3" : f.resolution] = formatSize(f.filesize);
                  }
                });
                liveSizes = map;
                render();
              }
            })
            .catch(() => {});
        }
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
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(btn.getAttribute("data-qidx"));
          if (qualities[idx]) {
            sendInstantQuality(qualities[idx]);
          }
        });
      });
    } else if (dropdownOpen && !onVideoPage) {
      shadow.querySelectorAll(".row[data-idx]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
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
      const changed =
        enabled !== (res.enabled !== false) ||
        showVideoBar !== (res.showVideoBar !== false) ||
        excluded !== !!res.excluded ||
        (res.lang && lang !== res.lang);

      enabled = res.enabled !== false;
      showVideoBar = res.showVideoBar !== false;
      excluded = !!res.excluded;
      if (res.lang) lang = res.lang;

      if (Array.isArray(res.media) && res.media.length > 0) {
        mediaItems = res.media;
        render();
      } else if (changed) {
        render();
      }
    } catch {}
  }

  // Click-away closes dropdown; Alt+Click bypasses interception; Magnet links go straight to StreamDownloader
  document.addEventListener(
    "click",
    (e) => {
      if (e.altKey) {
        try {
          const p = ext.runtime.sendMessage({ type: "BYPASS_NEXT_DOWNLOAD" });
          if (p && p.catch) p.catch(() => {});
        } catch {}
        return;
      }
      if (enabled && !excluded && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        const anchor = e.target && e.target.closest ? e.target.closest('a[href^="magnet:?"]') : null;
        if (anchor && anchor.href) {
          e.preventDefault();
          e.stopPropagation();
          try {
            const p = ext.runtime.sendMessage({
              type: "SEND_MEDIA",
              url: anchor.href,
              referrer: location.href,
              prompt: true,
            });
            if (p && p.catch) p.catch(() => {});
          } catch {}
          return;
        }
      }
      if (dropdownOpen && hostEl && !e.composedPath().includes(hostEl)) {
        dropdownOpen = false;
        render();
      }
    },
    true
  );

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dropdownOpen) {
      dropdownOpen = false;
      render();
    }
  });

  document.addEventListener("fullscreenchange", () => {
    render();
  });

  function collectPageLinks() {
    const seen = new Set();
    const out = [];
    const FILE_EXT_RE =
      /\.(zip|rar|7z|tar|gz|bz2|xz|iso|img|exe|msi|msix|mp4|mkv|webm|avi|mov|mp3|flac|wav|m4a|pdf|docx?|xlsx?|pptx?|apk|dmg|deb|rpm|bin|safetensors|gguf|onnx|torrent|png|jpe?g|webp|gif)(\?|#|$)/i;
    const FRAGMENT_FILE_RE =
      /#[^#]*\.(zip|rar|7z|tar|gz|iso|exe|msi|mp4|mkv|webm|mp3|pdf|bin|apk|torrent)$/i;
    const KNOWN_HOSTER_RE =
      /^https?:\/\/([^/]*\.)?(pixeldrain\.com\/u\/|gofile\.io\/d\/|mediafire\.com\/(file|download)\/|drive\.google\.com\/file\/d\/|dropbox\.com\/s\/|huggingface\.co\/.+\/blob\/|archive\.org\/details\/|sourceforge\.net\/projects\/.+\/files\/|github\.com\/.+\/releases\/download\/)/i;

    const addUrl = (raw) => {
      if (!raw || !/^(https?:\/\/|magnet:\?)/i.test(raw)) return;
      if (seen.has(raw)) return;
      seen.add(raw);
      out.push({ url: raw, referer: location.href });
    };

    // If user selected text containing links, prioritize links inside the selection
    let anchors = [];
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const frag = range.cloneContents();
      anchors = Array.from(frag.querySelectorAll("a[href]"));
    }
    if (anchors.length === 0) {
      anchors = Array.from(document.querySelectorAll("a[href]"));
    }

    anchors.forEach((a) => {
      const href = a.href;
      if (
        /^magnet:\?/i.test(href) ||
        FILE_EXT_RE.test(href) ||
        FRAGMENT_FILE_RE.test(href) ||
        KNOWN_HOSTER_RE.test(href) ||
        a.hasAttribute("download")
      ) {
        addUrl(href);
      }
    });

    document.querySelectorAll("video[src], audio[src], source[src]").forEach((el) => {
      addUrl(el.src);
    });
    mediaItems.forEach((m) => addUrl(m.url));
    return out.slice(0, 300);
  }

  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "COLLECT_PAGE_LINKS") {
      const res = { links: collectPageLinks() };
      if (typeof browser !== "undefined") return Promise.resolve(res);
      sendResponse(res);
      return true;
    }
    if (msg && msg.type === "MEDIA_DETECTED") {
      mediaItems = msg.media || [];
      if (msg.lang) lang = msg.lang;
      if (msg.showVideoBar !== undefined) showVideoBar = !!msg.showVideoBar;
      if (msg.excluded !== undefined) excluded = !!msg.excluded;
      if (mediaItems.length > 0) {
        render();
      }
    }
  });

  function handleUrlChange() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      dismissed = false;
      dropdownOpen = false;
      mediaItems = [];
      liveSizes = {};
      sizesFetchedUrl = "";
      render();
      syncFromBackground();
    }
  }

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener(() => {
      syncFromBackground();
    });
  }

  window.addEventListener("yt-navigate-finish", handleUrlChange);

  setInterval(() => {
    handleUrlChange();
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
