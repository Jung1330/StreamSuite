// StreamAmp MV3 Background Service Worker (Chrome / Edge / Firefox)

const api = typeof browser !== "undefined" ? browser : chrome;

const DEFAULT_TAB_STATE = {
  boostPercent: 100,
  bassBoost: false,
  mono: false,
  limiter: true,
};

const tabStates = new Map();

function supportsOffscreenTabCapture() {
  return Boolean(
    api.tabCapture &&
      typeof api.tabCapture.getMediaStreamId === "function" &&
      api.offscreen &&
      typeof api.offscreen.createDocument === "function"
  );
}

async function persistTabStates() {
  try {
    const obj = {};
    for (const [id, st] of tabStates.entries()) {
      obj[String(id)] = st;
    }
    if (api.storage?.session) {
      await api.storage.session.set({ streamamp_tabs: obj });
    }
  } catch {}
}

async function restoreTabStates() {
  try {
    if (api.storage?.session) {
      const res = await api.storage.session.get("streamamp_tabs");
      const obj = res?.streamamp_tabs;
      if (obj && typeof obj === "object") {
        for (const [k, v] of Object.entries(obj)) {
          tabStates.set(Number(k), { ...DEFAULT_TAB_STATE, ...v });
        }
      }
    }
  } catch {}
}

function isDefaultState(st) {
  return (
    Math.round(st.boostPercent) === 100 &&
    !st.bassBoost &&
    !st.mono
  );
}

async function updateBadge(tabId, st) {
  if (!api.action) return;
  try {
    if (isDefaultState(st)) {
      await api.action.setBadgeText({ tabId, text: "" });
      return;
    }

    const pct = Math.round(st.boostPercent);
    const text = pct > 100 ? `${pct}%` : st.bassBoost ? "BASS" : "MONO";
    let color = "#0284c7";
    if (pct >= 450) color = "#dc2626";
    else if (pct >= 280) color = "#d97706";

    await api.action.setBadgeText({ tabId, text });
    await api.action.setBadgeBackgroundColor({ tabId, color });
    if (api.action.setBadgeTextColor) {
      await api.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    }
  } catch {}
}

async function ensureOffscreenDocument() {
  const existing = await api.runtime.getContexts?.({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  if (existing && existing.length > 0) return;

  try {
    await api.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Amplify tab audio with Web Audio API GainNode, Bass Boost, and Soft Limiter",
    });
  } catch (err) {
    if (!String(err).includes("Only a single offscreen")) {
      throw err;
    }
  }
}

async function applyTabAudio(tabId, nextState) {
  const clean = {
    boostPercent: Math.max(100, Math.min(600, Number(nextState.boostPercent) || 100)),
    bassBoost: Boolean(nextState.bassBoost),
    mono: Boolean(nextState.mono),
    limiter: nextState.limiter !== false,
  };

  if (supportsOffscreenTabCapture()) {
    if (isDefaultState(clean)) {
      tabStates.delete(tabId);
      await persistTabStates();
      await updateBadge(tabId, clean);
      try {
        await api.runtime.sendMessage({
          target: "offscreen",
          type: "OFFSCREEN_STOP",
          tabId,
        });
      } catch {}
      return clean;
    }

    await ensureOffscreenDocument();

    const check = await api.runtime
      .sendMessage({
        target: "offscreen",
        type: "OFFSCREEN_HAS_TAB",
        tabId,
      })
      .catch(() => ({ hasPipeline: false }));

    let streamId = null;
    if (!check?.hasPipeline) {
      streamId = await new Promise((resolve, reject) => {
        api.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
          if (api.runtime.lastError) {
            reject(new Error(api.runtime.lastError.message));
          } else {
            resolve(id);
          }
        });
      });
    }

    const res = await api.runtime.sendMessage({
      target: "offscreen",
      type: "OFFSCREEN_APPLY",
      tabId,
      streamId,
      settings: clean,
    });

    if (!res?.ok) {
      throw new Error(res?.error || "Failed to boost tab audio");
    }
  } else {
    // Firefox MV3 & universal scripting mode
    try {
      await api.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ["content.js"],
      });
    } catch {}

    await api.tabs.sendMessage(tabId, {
      target: "content",
      type: "CONTENT_APPLY",
      settings: clean,
    });
  }

  if (isDefaultState(clean)) {
    tabStates.delete(tabId);
  } else {
    tabStates.set(tabId, clean);
  }
  await persistTabStates();
  await updateBadge(tabId, clean);
  return clean;
}

async function getTabPeak(tabId) {
  if (supportsOffscreenTabCapture()) {
    const res = await api.runtime
      .sendMessage({
        target: "offscreen",
        type: "OFFSCREEN_GET_PEAK",
        tabId,
      })
      .catch(() => ({ peak: 0, active: false }));
    return { peak: res?.peak || 0, active: Boolean(res?.active) };
  }
  const res = await api.tabs
    .sendMessage(tabId, {
      target: "content",
      type: "CONTENT_GET_PEAK",
    })
    .catch(() => ({ peak: 0, active: false }));
  return { peak: res?.peak || 0, active: Boolean(res?.active) };
}

api.tabs.onRemoved.addListener(async (tabId) => {
  if (tabStates.has(tabId)) {
    tabStates.delete(tabId);
    await persistTabStates();
  }
  if (supportsOffscreenTabCapture()) {
    api.runtime
      .sendMessage({ target: "offscreen", type: "OFFSCREEN_STOP", tabId })
      .catch(() => {});
  }
});

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target === "offscreen" || msg.target === "content") return;

  (async () => {
    await restoreTabStates();
    try {
      if (msg.type === "GET_TAB_STATE") {
        const st = tabStates.get(msg.tabId) || { ...DEFAULT_TAB_STATE };
        sendResponse({ ok: true, state: st });
      } else if (msg.type === "UPDATE_TAB_STATE") {
        const st = await applyTabAudio(msg.tabId, msg.state);
        sendResponse({ ok: true, state: st });
      } else if (msg.type === "RESET_TAB") {
        const st = await applyTabAudio(msg.tabId, { ...DEFAULT_TAB_STATE });
        sendResponse({ ok: true, state: st });
      } else if (msg.type === "GET_PEAK") {
        const p = await getTabPeak(msg.tabId);
        sendResponse({ ok: true, ...p });
      } else if (msg.type === "GET_ACTIVE_TABS") {
        const list = [];
        for (const [id, st] of tabStates.entries()) {
          try {
            const tab = await api.tabs.get(id);
            if (tab) {
              list.push({
                id: tab.id,
                title: tab.title || "Tab",
                boostPercent: st.boostPercent,
                bassBoost: st.bassBoost,
                mono: st.mono,
              });
            }
          } catch {
            tabStates.delete(id);
          }
        }
        sendResponse({ ok: true, tabs: list });
      } else if (msg.type === "FOCUS_TAB") {
        const tab = await api.tabs.update(msg.tabId, { active: true });
        if (tab?.windowId) {
          await api.windows.update(tab.windowId, { focused: true });
        }
        sendResponse({ ok: true });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});

restoreTabStates();
