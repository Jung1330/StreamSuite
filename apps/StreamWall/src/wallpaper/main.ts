import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  FitMode,
  Language,
  MonitorRenderPayload,
  PauseStateEvent,
  PlaybackSettings,
  WallpaperItem,
} from "../shared/types";
import { createAuroraTemplate } from "./templates/aurora";
import { createClockTemplate } from "./templates/clock";
import { createStarfieldTemplate } from "./templates/starfield";
import type { LiveTemplate } from "./templates/types";

const root = document.getElementById("wallpaper-root") as HTMLDivElement;

const params = new URLSearchParams(window.location.search);
const monitorId = params.get("monitor") ?? "";

let currentKey = "";
let currentPaused = false;
let currentPlayback: PlaybackSettings = {
  speed: 1.0,
  volume: 0.0,
  muted: true,
  fit: "cover",
};
let currentLanguage: Language = "tr";

let activeVideo: HTMLVideoElement | null = null;
let activeImg: HTMLImageElement | null = null;
let activeImgUrl = "";
let activeImgAnimated = false;
let activeFreezeCanvas: HTMLCanvasElement | null = null;
let activeIframe: HTMLIFrameElement | null = null;
let activeTemplate: LiveTemplate | null = null;

function clearStage(): void {
  if (activeTemplate) {
    activeTemplate.destroy();
    activeTemplate = null;
  }
  if (activeVideo) {
    activeVideo.pause();
    activeVideo.removeAttribute("src");
    activeVideo.load();
    activeVideo = null;
  }
  if (activeImg) {
    activeImg.removeAttribute("src");
    activeImg = null;
  }
  activeImgUrl = "";
  activeImgAnimated = false;
  activeFreezeCanvas = null;
  activeIframe = null;
  root.innerHTML = "";
}

function drawFittedImageToCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  fit: FitMode,
): void {
  const w = window.innerWidth || 1920;
  const h = window.innerHeight || 1080;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return;

  ctx.fillStyle = "#080a10";
  ctx.fillRect(0, 0, w, h);

  const iw = img.naturalWidth;
  const ih = img.naturalHeight;

  if (fit === "fill") {
    ctx.drawImage(img, 0, 0, w, h);
    return;
  }

  const scale =
    fit === "contain"
      ? Math.min(w / iw, h / ih)
      : Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (w - dw) * 0.5;
  const dy = (h - dh) * 0.5;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function applyPlaybackSettings(): void {
  if (activeVideo) {
    activeVideo.playbackRate = Math.max(0.5, Math.min(2.0, currentPlayback.speed));
    const shouldMute = currentPlayback.muted || currentPlayback.volume <= 0.001;
    activeVideo.muted = shouldMute;
    activeVideo.volume = shouldMute ? 0 : Math.max(0, Math.min(1, currentPlayback.volume));
    activeVideo.style.objectFit = currentPlayback.fit;
  }

  if (activeImg) {
    activeImg.style.objectFit = currentPlayback.fit;
  }

  if (activeTemplate) {
    activeTemplate.setOptions({
      speed: currentPlayback.speed,
      language: currentLanguage,
    });
  }

  if (activeIframe?.contentWindow) {
    activeIframe.contentWindow.postMessage(
      { type: "streamwall:playback", playback: currentPlayback, language: currentLanguage },
      "*",
    );
  }
}

function applyPauseState(paused: boolean): void {
  currentPaused = paused;

  if (activeVideo) {
    if (paused) {
      activeVideo.pause();
    } else {
      activeVideo.play().catch(() => {});
    }
  }

  if (activeTemplate) {
    activeTemplate.setPaused(paused);
  }

  // True 0% CPU/GPU for animated GIF / WebP: snapshot current frame onto canvas & detach src.
  if (activeImg && activeImgAnimated && activeFreezeCanvas) {
    if (paused) {
      if (activeImg.complete && activeImg.naturalWidth > 0) {
        drawFittedImageToCanvas(activeImg, activeFreezeCanvas, currentPlayback.fit);
        activeFreezeCanvas.classList.add("visible");
        activeImg.removeAttribute("src");
      }
    } else if (activeImgUrl && !activeImg.getAttribute("src")) {
      const canvasRef = activeFreezeCanvas;
      const imgRef = activeImg;
      imgRef.onload = () => {
        canvasRef.classList.remove("visible");
      };
      imgRef.src = activeImgUrl;
    }
  }

  if (activeIframe?.contentWindow) {
    activeIframe.contentWindow.postMessage(
      { type: "streamwall:pause", paused },
      "*",
    );
  }
}

function mountWallpaper(item: WallpaperItem): void {
  clearStage();

  if (item.kind === "builtin") {
    const canvas = document.createElement("canvas");
    canvas.className = "template-canvas";
    root.appendChild(canvas);

    const opts = {
      speed: currentPlayback.speed,
      language: currentLanguage,
    };

    if (item.source === "starfield") {
      activeTemplate = createStarfieldTemplate(canvas, opts);
    } else if (item.source === "clock") {
      activeTemplate = createClockTemplate(canvas, opts);
    } else {
      activeTemplate = createAuroraTemplate(canvas, opts);
    }
    activeTemplate.setPaused(currentPaused);
    return;
  }

  const url = item.mediaUrl;
  if (!url) return;

  if (item.kind === "video") {
    const video = document.createElement("video");
    video.className = "media-layer";
    video.src = url;
    video.loop = true;
    video.playsInline = true;
    video.autoplay = !currentPaused;
    video.preload = "auto";
    video.disablePictureInPicture = true;
    // Ensure frame 0 renders even if mounted while auto-paused (e.g. on battery).
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (currentPaused && video.currentTime === 0) {
          video.currentTime = 0.01;
        }
      },
      { once: true },
    );
    root.appendChild(video);
    activeVideo = video;
    applyPlaybackSettings();
    applyPauseState(currentPaused);
    return;
  }

  if (item.kind === "image") {
    const ext = (item.extension ?? "").toLowerCase();
    activeImgAnimated = ext === "gif" || ext === "webp";
    activeImgUrl = url;

    const img = document.createElement("img");
    img.className = "media-layer";
    img.src = url;
    img.decoding = "async";
    root.appendChild(img);
    activeImg = img;

    if (activeImgAnimated) {
      const freeze = document.createElement("canvas");
      freeze.className = "freeze-canvas";
      root.appendChild(freeze);
      activeFreezeCanvas = freeze;
    }

    applyPlaybackSettings();
    if (currentPaused && activeImgAnimated) {
      img.onload = () => applyPauseState(true);
    }
    return;
  }

  if (item.kind === "html") {
    const iframe = document.createElement("iframe");
    iframe.className = "html-frame";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
    iframe.src = url;
    iframe.onload = () => {
      applyPlaybackSettings();
      applyPauseState(currentPaused);
    };
    root.appendChild(iframe);
    activeIframe = iframe;
  }
}

function handleRenderPayload(payload: MonitorRenderPayload): void {
  if (monitorId && payload.monitorId && payload.monitorId !== monitorId) {
    return;
  }

  currentPlayback = payload.playback;
  currentLanguage = payload.language;

  if (!payload.wallpaper) {
    currentKey = "";
    clearStage();
    return;
  }

  const nextKey = `${payload.wallpaper.id}::${payload.wallpaper.source}`;
  if (nextKey !== currentKey) {
    currentKey = nextKey;
    currentPaused = payload.paused;
    mountWallpaper(payload.wallpaper);
  } else {
    applyPlaybackSettings();
    applyPauseState(payload.paused);
  }
}

async function bootstrap(): Promise<void> {
  await listen<MonitorRenderPayload>("wallpaper-update", (event) => {
    handleRenderPayload(event.payload);
  });

  await listen<PauseStateEvent>("wallpaper-pause-state", (event) => {
    applyPauseState(event.payload.paused);
  });

  if (monitorId) {
    try {
      const initial = await invoke<MonitorRenderPayload>("get_monitor_render_state", {
        monitorId,
      });
      handleRenderPayload(initial);
    } catch (err) {
      console.error("Failed to fetch initial render state:", err);
    }
  }
}

bootstrap();
