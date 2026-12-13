import type { LiveTemplate, TemplateOptions } from "./types";

interface Star {
  x: number;
  y: number;
  z: number;
  pz: number;
  tint: string;
  size: number;
}

const STAR_TINTS = ["#e0f2fe", "#f8fafc", "#bae6fd", "#c7d2fe", "#fef3c7"];

export function createStarfieldTemplate(
  canvas: HTMLCanvasElement,
  initialOpts: TemplateOptions,
): LiveTemplate {
  const ctx = canvas.getContext("2d", { alpha: false });
  let speed = initialOpts.speed;
  let paused = false;
  let rafId: number | null = null;
  let lastTs = 0;
  let driftTime = 0;

  const starCount = initialOpts.previewMode ? 130 : 420;
  const stars: Star[] = [];

  const resetStar = (s: Star, randomZ = false) => {
    s.x = (Math.random() - 0.5) * 2.2;
    s.y = (Math.random() - 0.5) * 2.2;
    s.z = randomZ ? Math.random() * 0.98 + 0.02 : 1.0;
    s.pz = s.z;
    s.tint = STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)];
    s.size = 0.8 + Math.random() * 1.4;
  };

  for (let i = 0; i < starCount; i++) {
    const s: Star = { x: 0, y: 0, z: 1, pz: 1, tint: "#f8fafc", size: 1 };
    resetStar(s, true);
    stars.push(s);
  }

  const resize = () => {
    const dpr = initialOpts.previewMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.floor((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(1, Math.floor((canvas.clientHeight || window.innerHeight) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const drawFrame = (dt: number) => {
    if (!ctx) return;
    resize();
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5 + Math.sin(driftTime * 0.18) * w * 0.04;
    const cy = h * 0.5 + Math.cos(driftTime * 0.14) * h * 0.035;
    const focal = Math.min(w, h) * 0.75;

    // Deep space background with subtle dual nebula clouds
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#040711");
    bg.addColorStop(0.5, "#080d1e");
    bg.addColorStop(1, "#050712");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const neb1 = ctx.createRadialGradient(
      w * 0.28 + Math.sin(driftTime * 0.1) * 30,
      h * 0.34,
      10,
      w * 0.28,
      h * 0.34,
      w * 0.42,
    );
    neb1.addColorStop(0, "rgba(56, 189, 248, 0.12)");
    neb1.addColorStop(0.5, "rgba(30, 64, 175, 0.05)");
    neb1.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(
      w * 0.74,
      h * 0.66 + Math.cos(driftTime * 0.11) * 25,
      10,
      w * 0.74,
      h * 0.66,
      w * 0.40,
    );
    neb2.addColorStop(0, "rgba(129, 140, 248, 0.13)");
    neb2.addColorStop(0.55, "rgba(76, 29, 149, 0.04)");
    neb2.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, w, h);

    const dz = dt * 0.14 * speed;
    driftTime += dt * speed;

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.pz = s.z;
      s.z -= dz;
      if (s.z <= 0.015) {
        resetStar(s, false);
        continue;
      }

      const sx = cx + (s.x / s.z) * focal;
      const sy = cy + (s.y / s.z) * focal;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) {
        resetStar(s, false);
        continue;
      }

      const px = cx + (s.x / s.pz) * focal;
      const py = cy + (s.y / s.pz) * focal;
      const depth = 1.0 - s.z;
      const alpha = Math.min(1, depth * 1.25);
      const radius = Math.max(0.55, depth * s.size * (initialOpts.previewMode ? 1.15 : 1.75));

      ctx.strokeStyle = s.tint;
      ctx.globalAlpha = alpha * 0.6;
      ctx.lineWidth = radius * 0.9;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      ctx.fillStyle = s.tint;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  };

  const loop = (ts: number) => {
    if (paused) {
      rafId = null;
      return;
    }
    if (lastTs === 0) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    drawFrame(dt);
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

  const onResize = () => drawFrame(0.016);
  window.addEventListener("resize", onResize);

  drawFrame(0.016);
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
    },
    renderSingleFrame() {
      drawFrame(0.016);
    },
    destroy() {
      paused = true;
      stop();
      window.removeEventListener("resize", onResize);
    },
  };
}
