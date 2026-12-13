import type { Language } from "../../shared/types";
import type { LiveTemplate, TemplateOptions } from "./types";

const MONTHS_TR = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const DAYS_TR = [
  "Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi",
];

const MONTHS_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAYS_EN = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

function formatDate(now: Date, lang: Language): string {
  if (lang === "en") {
    return `${DAYS_EN[now.getDay()]}, ${MONTHS_EN[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
  }
  return `${now.getDate()} ${MONTHS_TR[now.getMonth()]} ${now.getFullYear()} • ${DAYS_TR[now.getDay()]}`;
}

export function createClockTemplate(
  canvas: HTMLCanvasElement,
  initialOpts: TemplateOptions,
): LiveTemplate {
  const ctx = canvas.getContext("2d", { alpha: false });
  let speed = initialOpts.speed;
  let language: Language = initialOpts.language;
  let paused = false;
  let rafId: number | null = null;
  let phase = 0;
  let lastTs = 0;

  const resize = () => {
    const dpr = initialOpts.previewMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.floor((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(1, Math.floor((canvas.clientHeight || window.innerHeight) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const drawFrame = () => {
    if (!ctx) return;
    resize();
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = Math.min(w, h);

    // Fluent dark slate obsidian canvas
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#0a0e18");
    bg.addColorStop(0.5, "#0e1526");
    bg.addColorStop(1, "#090c16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Breathing dual ambient orbs
    const orb1X = cx - w * 0.16 + Math.sin(phase * 0.45) * w * 0.05;
    const orb1Y = cy - h * 0.12 + Math.cos(phase * 0.35) * h * 0.05;
    const g1 = ctx.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, scale * 0.55);
    g1.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    g1.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const orb2X = cx + w * 0.18 + Math.cos(phase * 0.4) * w * 0.05;
    const orb2Y = cy + h * 0.14 + Math.sin(phase * 0.32) * h * 0.05;
    const g2 = ctx.createRadialGradient(orb2X, orb2Y, 0, orb2X, orb2Y, scale * 0.52);
    g2.addColorStop(0, "rgba(129, 140, 248, 0.15)");
    g2.addColorStop(1, "rgba(129, 140, 248, 0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    const secProgress = (now.getSeconds() + now.getMilliseconds() / 1000) / 60;

    // Minimalist glass ring around clock
    const ringRadius = scale * 0.27;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = Math.max(1.5, scale * 0.003);
    ctx.stroke();

    // Smooth seconds progress arc
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + secProgress * Math.PI * 2;
    const arcGrad = ctx.createLinearGradient(cx - ringRadius, cy - ringRadius, cx + ringRadius, cy + ringRadius);
    arcGrad.addColorStop(0, "#38bdf8");
    arcGrad.addColorStop(0.5, "#2dd4bf");
    arcGrad.addColorStop(1, "#818cf8");
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, startAngle, endAngle);
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = Math.max(2, scale * 0.005);
    ctx.lineCap = "round";
    ctx.stroke();

    // Time readout (HH:MM)
    const timeFontPx = Math.round(scale * 0.145);
    ctx.font = `300 ${timeFontPx}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(`${hh}:${mm}`, cx, cy - scale * 0.02);

    // Subtle seconds pill below time
    const secFontPx = Math.max(11, Math.round(scale * 0.032));
    ctx.font = `500 ${secFontPx}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = "#38bdf8";
    ctx.fillText(ss, cx, cy + scale * 0.095);

    // Localized date below ring
    if (!initialOpts.previewMode) {
      const dateFontPx = Math.max(13, Math.round(scale * 0.025));
      ctx.font = `400 ${dateFontPx}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
      ctx.fillText(formatDate(now, language), cx, cy + ringRadius + scale * 0.075);
    }

    ctx.restore();
  };

  const loop = (ts: number) => {
    if (paused) {
      rafId = null;
      return;
    }
    if (lastTs === 0) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    phase += dt * speed;
    drawFrame();
    rafId = requestAnimationFrame(loop);
  };

  const start = () => {
    if (rafId !== null || paused) return;
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  };

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onResize = () => drawFrame();
  window.addEventListener("resize", onResize);

  drawFrame();
  if (!initialOpts.previewMode) {
    start();
  } else {
    paused = true;
  }

  return {
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused) {
        stop();
      } else {
        start();
      }
    },
    setOptions(opts: Partial<TemplateOptions>) {
      if (typeof opts.speed === "number") {
        speed = Math.max(0.5, Math.min(2.0, opts.speed));
      }
      if (opts.language) {
        language = opts.language;
        drawFrame();
      }
    },
    renderSingleFrame() {
      drawFrame();
    },
    destroy() {
      paused = true;
      stop();
      window.removeEventListener("resize", onResize);
    },
  };
}
