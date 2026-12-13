// StreamAmp Content Script Web Audio Booster (Firefox MV3 & universal fallback)
// Hooks HTML5 <video> and <audio> elements with GainNode (100%-600%),
// 80 Hz LowShelf Bass Boost, Mono toggle, and DynamicsCompressorNode Soft Limiter.

(() => {
  if (window.__streamAmpInjected) return;
  window.__streamAmpInjected = true;

  const api = typeof browser !== "undefined" ? browser : chrome;
  const mediaNodes = new WeakMap();
  let sharedCtx = null;
  let sharedBass = null;
  let sharedGain = null;
  let sharedMono = null;
  let sharedLimiter = null;
  let sharedAnalyser = null;
  let sharedTimeDomain = null;
  let limiterConnected = true;

  let currentSettings = {
    boostPercent: 100,
    bassBoost: false,
    mono: false,
    limiter: true,
  };

  function ensureAudioGraph() {
    if (sharedCtx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    sharedCtx = new AudioCtx();
    sharedBass = sharedCtx.createBiquadFilter();
    sharedBass.type = "lowshelf";
    sharedBass.frequency.value = 80;
    sharedBass.gain.value = 0;

    sharedGain = sharedCtx.createGain();
    sharedGain.gain.value = 1.0;

    sharedMono = sharedCtx.createGain();
    sharedMono.gain.value = 1.0;

    sharedLimiter = sharedCtx.createDynamicsCompressor();
    sharedLimiter.threshold.value = -3.0;
    sharedLimiter.knee.value = 12.0;
    sharedLimiter.ratio.value = 12.0;
    sharedLimiter.attack.value = 0.003;
    sharedLimiter.release.value = 0.15;

    sharedAnalyser = sharedCtx.createAnalyser();
    sharedAnalyser.fftSize = 256;
    sharedTimeDomain = new Float32Array(sharedAnalyser.fftSize);

    sharedBass.connect(sharedGain);
    sharedGain.connect(sharedMono);
    sharedMono.connect(sharedLimiter);
    sharedLimiter.connect(sharedAnalyser);
    sharedAnalyser.connect(sharedCtx.destination);
    limiterConnected = true;
  }

  function attachElement(el) {
    if (!el || mediaNodes.has(el)) return;
    ensureAudioGraph();
    if (!sharedCtx || !sharedBass) return;

    try {
      const src = sharedCtx.createMediaElementSource(el);
      src.connect(sharedBass);
      mediaNodes.set(el, src);
      el.addEventListener("play", () => {
        if (sharedCtx && sharedCtx.state === "suspended") {
          sharedCtx.resume().catch(() => {});
        }
      });
    } catch {
      // Element already connected or cross-origin restricted
    }
  }

  function scanMediaElements() {
    document.querySelectorAll("video, audio").forEach(attachElement);
  }

  function applySettings(settings) {
    currentSettings = { ...currentSettings, ...settings };
    const isModified =
      currentSettings.boostPercent > 100 ||
      currentSettings.bassBoost ||
      currentSettings.mono;

    if (isModified || sharedCtx) {
      scanMediaElements();
    }
    if (!sharedCtx) return;

    const now = sharedCtx.currentTime;
    const ratio = Math.max(1.0, Math.min(6.0, (currentSettings.boostPercent || 100) / 100));
    sharedGain.gain.setTargetAtTime(ratio, now, 0.015);
    sharedBass.gain.setTargetAtTime(currentSettings.bassBoost ? 8.0 : 0.0, now, 0.02);

    if (currentSettings.mono) {
      sharedMono.channelCount = 1;
      sharedMono.channelCountMode = "explicit";
      sharedMono.channelInterpretation = "speakers";
    } else {
      sharedMono.channelCount = 2;
      sharedMono.channelCountMode = "max";
      sharedMono.channelInterpretation = "speakers";
    }

    const useLimiter = currentSettings.limiter !== false;
    if (limiterConnected !== useLimiter) {
      sharedMono.disconnect();
      sharedLimiter.disconnect();
      if (useLimiter) {
        sharedMono.connect(sharedLimiter);
        sharedLimiter.connect(sharedAnalyser);
      } else {
        sharedMono.connect(sharedAnalyser);
      }
      limiterConnected = useLimiter;
    }

    if (sharedCtx.state === "suspended") {
      sharedCtx.resume().catch(() => {});
    }
  }

  function getPeak() {
    if (!sharedAnalyser || !sharedTimeDomain) return 0;
    sharedAnalyser.getFloatTimeDomainData(sharedTimeDomain);
    let maxAmp = 0;
    for (let i = 0; i < sharedTimeDomain.length; i++) {
      const a = Math.abs(sharedTimeDomain[i]);
      if (a > maxAmp) maxAmp = a;
    }
    return Math.min(1, maxAmp);
  }

  const observer = new MutationObserver(() => {
    if (sharedCtx) scanMediaElements();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.target !== "content") return;
    if (msg.type === "CONTENT_APPLY") {
      applySettings(msg.settings);
      sendResponse({ ok: true });
    } else if (msg.type === "CONTENT_GET_PEAK") {
      sendResponse({ ok: true, peak: getPeak(), active: Boolean(sharedCtx) });
    }
    return true;
  });
})();
