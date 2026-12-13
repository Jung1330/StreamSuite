// StreamAmp MV3 Offscreen Web Audio DSP Host (Chrome / Edge)
// Chain: MediaStreamSource -> LowShelf (80Hz Bass Boost) -> GainNode (100%-600%)
//        -> Mono Stage -> DynamicsCompressorNode (Soft Limiter) -> Analyser -> Destination

const tabPipelines = new Map();

function applySettingsToPipeline(pipeline, settings) {
  const { ctx, bassFilter, gainNode, monoNode, limiterNode, analyserNode } = pipeline;
  const now = ctx.currentTime;

  const boostRatio = Math.max(1.0, Math.min(6.0, (settings.boostPercent || 100) / 100));
  gainNode.gain.setTargetAtTime(boostRatio, now, 0.015);

  const bassGain = settings.bassBoost ? 8.0 : 0.0;
  bassFilter.gain.setTargetAtTime(bassGain, now, 0.02);

  if (settings.mono) {
    monoNode.channelCount = 1;
    monoNode.channelCountMode = "explicit";
    monoNode.channelInterpretation = "speakers";
  } else {
    monoNode.channelCount = 2;
    monoNode.channelCountMode = "max";
    monoNode.channelInterpretation = "speakers";
  }

  const useLimiter = settings.limiter !== false;
  if (pipeline.limiterActive !== useLimiter) {
    monoNode.disconnect();
    limiterNode.disconnect();
    if (useLimiter) {
      monoNode.connect(limiterNode);
      limiterNode.connect(analyserNode);
    } else {
      monoNode.connect(analyserNode);
    }
    pipeline.limiterActive = useLimiter;
  }

  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

async function startOrUpdateTab(tabId, streamId, settings) {
  let pipeline = tabPipelines.get(tabId);

  if (!pipeline) {
    if (!streamId) {
      throw new Error("Missing tab capture streamId");
    }

    const mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    });

    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(mediaStream);

    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = "lowshelf";
    bassFilter.frequency.value = 80;
    bassFilter.gain.value = 0;

    const gainNode = ctx.createGain();
    gainNode.gain.value = 1.0;

    const monoNode = ctx.createGain();
    monoNode.gain.value = 1.0;

    // Soft Limiter (DynamicsCompressorNode) prevents digital clipping at high boost
    const limiterNode = ctx.createDynamicsCompressor();
    limiterNode.threshold.value = -3.0;
    limiterNode.knee.value = 12.0;
    limiterNode.ratio.value = 12.0;
    limiterNode.attack.value = 0.003;
    limiterNode.release.value = 0.15;

    const analyserNode = ctx.createAnalyser();
    analyserNode.fftSize = 256;
    analyserNode.smoothingTimeConstant = 0.65;

    source.connect(bassFilter);
    bassFilter.connect(gainNode);
    gainNode.connect(monoNode);
    monoNode.connect(limiterNode);
    limiterNode.connect(analyserNode);
    analyserNode.connect(ctx.destination);

    pipeline = {
      ctx,
      mediaStream,
      source,
      bassFilter,
      gainNode,
      monoNode,
      limiterNode,
      analyserNode,
      limiterActive: true,
      timeDomain: new Float32Array(analyserNode.fftSize),
    };

    mediaStream.getTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        stopTab(tabId);
      });
    });

    tabPipelines.set(tabId, pipeline);
  }

  applySettingsToPipeline(pipeline, settings);
}

function stopTab(tabId) {
  const pipeline = tabPipelines.get(tabId);
  if (!pipeline) return;
  tabPipelines.delete(tabId);

  try {
    pipeline.mediaStream.getTracks().forEach((t) => t.stop());
  } catch {}
  try {
    pipeline.ctx.close();
  } catch {}
}

function getTabPeak(tabId) {
  const pipeline = tabPipelines.get(tabId);
  if (!pipeline) return { peak: 0, active: false };
  pipeline.analyserNode.getFloatTimeDomainData(pipeline.timeDomain);
  let maxAmp = 0;
  for (let i = 0; i < pipeline.timeDomain.length; i++) {
    const abs = Math.abs(pipeline.timeDomain[i]);
    if (abs > maxAmp) maxAmp = abs;
  }
  return {
    peak: Math.min(1, maxAmp),
    active: true,
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== "offscreen") return;

  (async () => {
    try {
      if (msg.type === "OFFSCREEN_APPLY") {
        await startOrUpdateTab(msg.tabId, msg.streamId, msg.settings);
        sendResponse({ ok: true, hasPipeline: true });
      } else if (msg.type === "OFFSCREEN_STOP") {
        stopTab(msg.tabId);
        sendResponse({ ok: true });
      } else if (msg.type === "OFFSCREEN_HAS_TAB") {
        sendResponse({ ok: true, hasPipeline: tabPipelines.has(msg.tabId) });
      } else if (msg.type === "OFFSCREEN_GET_PEAK") {
        sendResponse({ ok: true, ...getTabPeak(msg.tabId) });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});
