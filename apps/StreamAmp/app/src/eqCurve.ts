import { AudioSettings, EQ_FREQUENCIES } from "./types";

/**
 * Evaluates approximate real-time acoustic frequency response (in dB)
 * combining 10-band EQ, 80 Hz low-shelf Bass Boost, and 2-4 kHz Voice Clarity.
 */
function lowShelfDb(freq: number, fc: number, gainDb: number): number {
  if (Math.abs(gainDb) < 0.05) return 0;
  // Smooth 2nd-order Butterworth shelf approximation
  const ratio = freq / fc;
  const r4 = Math.pow(ratio, 4);
  return gainDb / (1 + r4);
}

function peakingDb(freq: number, fc: number, gainDb: number, q: number): number {
  if (Math.abs(gainDb) < 0.05) return 0;
  const x = Math.log2(freq / fc);
  const bw = 1.0 / q;
  return gainDb * Math.exp(-(x * x) / (2 * bw * bw * 0.45));
}

function graphicEqDb(freq: number, bands: number[]): number {
  const logF = Math.log2(freq);
  const logBands = EQ_FREQUENCIES.map((f) => Math.log2(f));

  if (logF <= logBands[0]) return bands[0] ?? 0;
  if (logF >= logBands[logBands.length - 1]) return bands[bands.length - 1] ?? 0;

  // Find segment and use smooth cosine / Hermite interpolation
  let i = 0;
  while (i < logBands.length - 2 && logF > logBands[i + 1]) {
    i++;
  }
  const t = (logF - logBands[i]) / (logBands[i + 1] - logBands[i]);
  const p0 = bands[Math.max(0, i - 1)] ?? 0;
  const p1 = bands[i] ?? 0;
  const p2 = bands[i + 1] ?? 0;
  const p3 = bands[Math.min(bands.length - 1, i + 2)] ?? 0;

  // Catmull-Rom spline for natural continuous acoustic response
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export function drawEqResponseCurve(
  canvas: HTMLCanvasElement,
  settings: AudioSettings,
  livePeak = 0
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(240, Math.floor(rect.width));
  const height = Math.max(96, Math.floor(rect.height));

  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const padL = 32;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minFreq = 20;
  const maxFreq = 20000;
  const logMin = Math.log10(minFreq);
  const logMax = Math.log10(maxFreq);

  const maxDb = 15;
  const minDb = -15;

  const freqToX = (f: number) =>
    padL + ((Math.log10(f) - logMin) / (logMax - logMin)) * plotW;
  const dbToY = (db: number) => {
    const clamped = Math.max(minDb, Math.min(maxDb, db));
    return padT + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
  };

  // Horizontal dB grid lines
  const dbTicks = [12, 6, 0, -6, -12];
  ctx.font = "500 9.5px 'Segoe UI Variable', 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (const db of dbTicks) {
    const y = Math.round(dbToY(db)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.strokeStyle =
      db === 0 ? "rgba(148, 163, 184, 0.28)" : "rgba(148, 163, 184, 0.09)";
    ctx.lineWidth = db === 0 ? 1.1 : 1;
    ctx.stroke();

    ctx.fillStyle = db === 0 ? "rgba(226, 232, 240, 0.72)" : "rgba(148, 163, 184, 0.48)";
    ctx.fillText(db > 0 ? `+${db}` : `${db}`, padL - 6, y);
  }

  // Vertical frequency grid lines
  const freqTicks: Array<[number, string]> = [
    [31, "31"],
    [62, "62"],
    [125, "125"],
    [250, "250"],
    [500, "500"],
    [1000, "1k"],
    [2000, "2k"],
    [4000, "4k"],
    [8000, "8k"],
    [16000, "16k"],
  ];

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const [f, label] of freqTicks) {
    const x = Math.round(freqToX(f)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "rgba(148, 163, 184, 0.52)";
    ctx.fillText(label, x, padT + plotH + 5);
  }

  // Build curve points
  const samples = 140;
  const pts: Array<{ x: number; y: number }> = [];
  const zeroY = dbToY(0);

  for (let s = 0; s <= samples; s++) {
    const ratio = s / samples;
    const freq = Math.pow(10, logMin + ratio * (logMax - logMin));
    let totalDb = 0;
    if (!settings.bypassed) {
      totalDb += graphicEqDb(freq, settings.eqBands);
      totalDb += lowShelfDb(freq, 80, settings.bassBoostDb);
      if (settings.voiceClarity) {
        totalDb += peakingDb(freq, 2800, 3.5, 1.1);
        totalDb += peakingDb(freq, 4000, 2.0, 1.4);
      }
    }
    pts.push({ x: freqToX(freq), y: dbToY(totalDb) });
  }

  // Subtle ambient fill between curve and 0 dB line
  const fillGrad = ctx.createLinearGradient(padL, padT, width - padR, padT);
  if (settings.bypassed) {
    fillGrad.addColorStop(0, "rgba(100, 116, 139, 0.12)");
    fillGrad.addColorStop(1, "rgba(100, 116, 139, 0.08)");
  } else {
    const energy = 0.16 + Math.min(0.18, livePeak * 0.2);
    fillGrad.addColorStop(0, `rgba(34, 211, 238, ${energy.toFixed(2)})`);
    fillGrad.addColorStop(0.55, `rgba(59, 130, 246, ${(energy * 0.9).toFixed(2)})`);
    fillGrad.addColorStop(1, `rgba(139, 92, 246, ${(energy * 0.95).toFixed(2)})`);
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, zeroY);
  for (const pt of pts) {
    ctx.lineTo(pt.x, pt.y);
  }
  ctx.lineTo(pts[pts.length - 1].x, zeroY);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  // Stroke main response line with glow
  const strokeGrad = ctx.createLinearGradient(padL, 0, width - padR, 0);
  if (settings.bypassed) {
    strokeGrad.addColorStop(0, "rgba(148, 163, 184, 0.5)");
    strokeGrad.addColorStop(1, "rgba(148, 163, 184, 0.4)");
  } else {
    strokeGrad.addColorStop(0, "#22D3EE");
    strokeGrad.addColorStop(0.52, "#60A5FA");
    strokeGrad.addColorStop(1, "#A78BFA");
  }

  ctx.beginPath();
  pts.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (!settings.bypassed) {
    ctx.shadowColor = "rgba(56, 189, 248, 0.45)";
    ctx.shadowBlur = 8;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Draw crisp anchor dots at the 10 EQ band frequencies
  if (!settings.bypassed) {
    for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
      const f = EQ_FREQUENCIES[i];
      const totalDb =
        (settings.eqBands[i] ?? 0) +
        lowShelfDb(f, 80, settings.bassBoostDb) +
        (settings.voiceClarity
          ? peakingDb(f, 2800, 3.5, 1.1) + peakingDb(f, 4000, 2.0, 1.4)
          : 0);
      const x = freqToX(f);
      const y = dbToY(totalDb);

      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0F19";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#7DD3FC";
      ctx.stroke();
    }
  }

  ctx.restore();
}
