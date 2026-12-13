import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeftRight,
  BookMarked,
  BookOpen,
  Check,
  ClipboardPaste,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  Keyboard,
  Languages,
  Save,
  ScanText,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Zap,
  AlertCircle,
} from "lucide-react";
import {
  AppSettings,
  HistoryItem,
  LANGUAGES,
  OpenMainPayload,
  ToggleVocabResponse,
  TranslateResponse,
  TranslationProvider,
  UiLang,
  VocabItem,
  buildPosSummary,
  formatPosLabel,
  getLangShort,
} from "../types";
import { t } from "../i18n";

type TabId = "translator" | "vocab" | "history" | "settings";
type ShortcutField = "shortcut" | "ocr_shortcut" | "writeback_shortcut";

const DEFAULT_SETTINGS: AppSettings = {
  ui_lang: "tr",
  shortcut: "Ctrl+Alt+T",
  ocr_shortcut: "Ctrl+Alt+O",
  writeback_shortcut: "Ctrl+Alt+W",
  double_ctrl_c: false,
  auto_copy_on_shortcut: true,
  provider: "free",
  default_target: "smart",
  deepl_api_key: "",
  deepl_use_pro: false,
  openai_api_key: "",
  openai_base_url: "https://api.openai.com/v1/chat/completions",
  openai_model: "gpt-4o-mini",
};

export const MainView: React.FC = () => {
  const [tab, setTab] = useState<TabId>("translator");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [draftSettings, setDraftSettings] =
    useState<AppSettings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyQuery, setHistoryQuery] = useState("");
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [vocabQuery, setVocabQuery] = useState("");
  const [cacheSize, setCacheSize] = useState(0);

  // Translator state
  const [sourceText, setSourceText] = useState("");
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("smart");
  const [result, setResult] = useState<TranslateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Settings UX state
  const [recordingField, setRecordingField] = useState<ShortcutField | null>(
    null
  );
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(
    null
  );

  const debounceRef = useRef<number | null>(null);
  const uiLang: UiLang = settings.ui_lang === "en" ? "en" : "tr";

  const showToast = useCallback((type: "ok" | "err", msg: string) => {
    setToast({ type, msg });
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshHistory = useCallback(() => {
    invoke<HistoryItem[]>("get_history")
      .then(setHistory)
      .catch(() => {});
  }, []);

  const refreshVocab = useCallback(() => {
    invoke<VocabItem[]>("get_vocab")
      .then(setVocab)
      .catch(() => {});
  }, []);

  const refreshCacheSize = useCallback(() => {
    invoke<number>("get_cache_size")
      .then(setCacheSize)
      .catch(() => {});
  }, []);

  // Initial load & listeners
  useEffect(() => {
    invoke<AppSettings>("get_settings")
      .then((s) => {
        setSettings(s);
        setDraftSettings(s);
        setTargetLang(s.default_target || "smart");
      })
      .catch(() => {});

    refreshHistory();
    refreshVocab();
    refreshCacheSize();

    let unlistenHist: (() => void) | undefined;
    let unlistenVocab: (() => void) | undefined;
    let unlistenOpen: (() => void) | undefined;

    listen("history-updated", () => {
      refreshHistory();
      refreshCacheSize();
    }).then((fn) => {
      unlistenHist = fn;
    });

    listen("vocab-updated", () => {
      refreshVocab();
    }).then((fn) => {
      unlistenVocab = fn;
    });

    listen<OpenMainPayload>("open-in-main", (event) => {
      const p = event.payload;
      setTab("translator");
      setSourceText(p.text);
      setSourceLang(p.source_lang || "auto");
      setTargetLang(p.target_lang || "smart");
      if (p.translated_text) {
        setResult({
          source_text: p.text,
          translated_text: p.translated_text,
          detected_source_lang: p.source_lang || "auto",
          target_lang: p.target_lang || "tr",
          provider: settings.provider,
          cached: false,
          latency_ms: 0,
          dict_entries: [],
        });
      }
    }).then((fn) => {
      unlistenOpen = fn;
    });

    return () => {
      unlistenHist?.();
      unlistenVocab?.();
      unlistenOpen?.();
    };
  }, [refreshHistory, refreshVocab, refreshCacheSize, settings.provider]);

  const executeTranslate = useCallback(
    async (text: string, src: string, tgt: string, saveHist = true) => {
      const trimmed = text.trim();
      if (!trimmed) {
        setResult(null);
        setError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await invoke<TranslateResponse>("translate_text", {
          req: {
            text: trimmed,
            source_lang: src,
            target_lang: tgt,
            save_history: saveHist,
          },
        });
        setResult(res);
        refreshCacheSize();
      } catch (err) {
        setError(String(err));
      } finally {
        setLoading(false);
      }
    },
    [refreshCacheSize]
  );

  // Debounced auto-translate when typing
  useEffect(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    if (!sourceText.trim()) {
      setResult(null);
      setError(null);
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      executeTranslate(sourceText, sourceLang, targetLang, true);
    }, 450);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [sourceText, sourceLang, targetLang, executeTranslate]);

  const isCurrentStarred =
    !!result &&
    vocab.some(
      (v) =>
        v.source_text.toLowerCase() === result.source_text.trim().toLowerCase() &&
        v.target_lang.toLowerCase() === result.target_lang.toLowerCase()
    );

  const handleToggleStar = async () => {
    if (!result?.translated_text) return;
    try {
      const resp = await invoke<ToggleVocabResponse>("toggle_vocab", {
        req: {
          source_text: result.source_text,
          translated_text: result.translated_text,
          source_lang: result.detected_source_lang || sourceLang,
          target_lang: result.target_lang,
          pos_summary: buildPosSummary(result.dict_entries),
        },
      });
      setVocab(resp.items);
      showToast(
        "ok",
        resp.saved ? t(uiLang, "vocabSaved") : t(uiLang, "vocabRemoved")
      );
    } catch (err) {
      showToast("err", String(err));
    }
  };

  const handleExportCsv = async () => {
    try {
      const savedPath = await invoke<string>("export_vocab_csv");
      showToast("ok", `${t(uiLang, "exportSuccess")} ${savedPath}`);
    } catch (err) {
      showToast("err", String(err));
    }
  };

  const handleToggleUiLang = async (lang: UiLang) => {
    const next: AppSettings = { ...settings, ui_lang: lang };
    setSettings(next);
    setDraftSettings((d) => ({ ...d, ui_lang: lang }));
    try {
      await invoke<AppSettings>("save_app_settings", { newSettings: next });
    } catch {
      // ignore
    }
  };

  const handleSwap = () => {
    const curSrc =
      sourceLang === "auto"
        ? result?.detected_source_lang || "en"
        : sourceLang;
    const curTgt =
      targetLang === "smart" ? result?.target_lang || "tr" : targetLang;

    const nextText = result?.translated_text || sourceText;
    setSourceLang(curTgt);
    setTargetLang(curSrc);
    setSourceText(nextText);
  };

  const handleCopy = async (text: string, key: string) => {
    if (!text) return;
    try {
      await invoke("copy_to_clipboard", { text });
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const handlePaste = async () => {
    try {
      const txt = await invoke<string>("read_clipboard");
      if (txt) {
        setSourceText(txt);
      }
    } catch {
      // ignore
    }
  };

  const handleSaveSettings = async () => {
    try {
      const saved = await invoke<AppSettings>("save_app_settings", {
        newSettings: draftSettings,
      });
      setSettings(saved);
      setDraftSettings(saved);
      showToast("ok", t(saved.ui_lang, "settingsSaved"));
    } catch (err) {
      showToast("err", String(err));
    }
  };

  const handleClearCache = async () => {
    try {
      await invoke<number>("clear_cache");
      setCacheSize(0);
      showToast("ok", t(uiLang, "cacheCleared"));
    } catch (err) {
      showToast("err", String(err));
    }
  };

  const handleShortcutKeyDown = (
    field: ShortcutField,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (recordingField !== field) return;
    e.preventDefault();
    e.stopPropagation();

    const key = e.key;
    if (["Control", "Alt", "Shift", "Meta"].includes(key)) {
      return;
    }

    const parts: string[] = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");

    let normalizedKey = key.length === 1 ? key.toUpperCase() : key;
    if (normalizedKey === " ") normalizedKey = "Space";

    if (parts.length === 0) {
      return;
    }
    parts.push(normalizedKey);

    setDraftSettings((d) => ({ ...d, [field]: parts.join("+") }));
    setRecordingField(null);
  };

  const filteredHistory = history.filter((item) => {
    if (!historyQuery.trim()) return true;
    const q = historyQuery.toLowerCase();
    return (
      item.source_text.toLowerCase().includes(q) ||
      item.translated_text.toLowerCase().includes(q)
    );
  });

  const filteredVocab = vocab.filter((item) => {
    if (!vocabQuery.trim()) return true;
    const q = vocabQuery.toLowerCase();
    return (
      item.source_text.toLowerCase().includes(q) ||
      item.translated_text.toLowerCase().includes(q) ||
      item.pos_summary.toLowerCase().includes(q)
    );
  });

  const formatTime = (unixSecs: number) => {
    if (!unixSecs) return "";
    const d = new Date(unixSecs * 1000);
    return d.toLocaleTimeString(uiLang === "tr" ? "tr-TR" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090B10] text-slate-100 select-none overflow-hidden">
      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.07] bg-[#0D111A]/90">
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/icon.png"
            alt="StreamTranslate"
            className="w-8 h-8 rounded-xl shadow-md shadow-sky-500/15"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-[14.5px] font-semibold tracking-tight text-white">
                Stream<span className="text-sky-400">Translate</span>
              </h1>
              <span className="hidden lg:inline text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400 border border-white/[0.08]">
                {settings.shortcut}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-400">
              {t(uiLang, "appTagline")}
            </p>
          </div>
        </div>

        {/* Navigation Pills */}
        <nav className="flex items-center gap-1 bg-[#121724] p-1 rounded-xl border border-white/[0.07]">
          {(
            [
              {
                id: "translator",
                label: t(uiLang, "tabTranslator"),
                icon: Languages,
              },
              {
                id: "vocab",
                label: `${t(uiLang, "tabVocab")} (${vocab.length})`,
                icon: BookMarked,
              },
              {
                id: "history",
                label: `${t(uiLang, "tabHistory")} (${history.length})`,
                icon: Clock,
              },
              {
                id: "settings",
                label: t(uiLang, "tabSettings"),
                icon: Settings,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  if (id === "settings") {
                    setDraftSettings(settings);
                    refreshCacheSize();
                  }
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  active
                    ? "bg-gradient-to-r from-sky-500/20 to-indigo-500/20 text-sky-300 border border-sky-400/30 shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </nav>

        {/* Right Actions: Screen OCR + Mini Popup + TR/EN Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => invoke("start_ocr_capture").catch(() => {})}
            title={`${t(uiLang, "ocrCaptureBtn")} (${settings.ocr_shortcut})`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-400/25 transition-colors"
          >
            <ScanText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(uiLang, "ocrCaptureBtn")}</span>
          </button>

          <button
            onClick={() => invoke("trigger_clipboard_popup").catch(() => {})}
            title={t(uiLang, "popupClipboardBtn")}
            className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/[0.08] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            {t(uiLang, "popupClipboardBtn")}
          </button>

          <div className="flex items-center bg-[#121724] p-0.5 rounded-lg border border-white/[0.08] text-[11px] font-semibold">
            <button
              onClick={() => handleToggleUiLang("tr")}
              className={`px-2 py-1 rounded-md transition-colors ${
                uiLang === "tr"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              TR
            </button>
            <button
              onClick={() => handleToggleUiLang("en")}
              className={`px-2 py-1 rounded-md transition-colors ${
                uiLang === "en"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-hidden p-5">
        {tab === "translator" && (
          <div className="h-full flex flex-col gap-3.5">
            {/* Language Controls Bar */}
            <div className="flex items-center justify-between gap-3 bg-[#111520] px-3.5 py-2.5 rounded-xl border border-white/[0.07]">
              <div className="flex items-center gap-2 flex-1">
                <select
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  className="bg-[#181E2E] hover:bg-[#1E263A] text-xs font-medium text-slate-200 rounded-lg px-3 py-1.5 border border-white/10 focus:outline-none focus:border-sky-400/60 cursor-pointer"
                >
                  <option value="auto">
                    {sourceLang === "auto" && result?.detected_source_lang
                      ? `${t(uiLang, "autoDetect")} (${getLangShort(
                          result.detected_source_lang
                        )})`
                      : t(uiLang, "autoDetect")}
                  </option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {uiLang === "tr" ? l.labelTr : l.labelEn}
                    </option>
                  ))}
                </select>

                <button
                  onClick={handleSwap}
                  title={t(uiLang, "swapLanguages")}
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 text-slate-300 hover:text-sky-300 border border-white/[0.08] transition-colors"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>

                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="bg-[#181E2E] hover:bg-[#1E263A] text-xs font-medium text-sky-300 rounded-lg px-3 py-1.5 border border-sky-500/30 focus:outline-none focus:border-sky-400 cursor-pointer"
                >
                  <option value="smart">
                    {targetLang === "smart" && result?.target_lang
                      ? `${t(uiLang, "smartTarget")} → ${getLangShort(
                          result.target_lang
                        )}`
                      : t(uiLang, "smartTarget")}
                  </option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {uiLang === "tr" ? l.labelTr : l.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handlePaste}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  {t(uiLang, "pasteClipboard")}
                </button>
                <button
                  onClick={() =>
                    executeTranslate(sourceText, sourceLang, targetLang, true)
                  }
                  disabled={!sourceText.trim() || loading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white shadow-md shadow-sky-500/20 disabled:opacity-40 transition-all"
                >
                  {loading ? t(uiLang, "translating") : t(uiLang, "translateNow")}
                </button>
              </div>
            </div>

            {/* Dual Panes */}
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Source Pane */}
              <div className="flex flex-col rounded-2xl bg-[#111520] border border-white/[0.08] focus-within:border-sky-500/40 overflow-hidden transition-colors">
                <textarea
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder={t(uiLang, "sourcePlaceholder")}
                  className="flex-1 w-full bg-transparent p-4 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none select-text"
                />
                <div className="flex items-center justify-between px-3.5 py-2 border-t border-white/[0.06] bg-white/[0.015] text-[11px] text-slate-500">
                  <span>{sourceText.length} chars</span>
                  {sourceText && (
                    <button
                      onClick={() => {
                        setSourceText("");
                        setResult(null);
                        setError(null);
                      }}
                      className="text-slate-400 hover:text-rose-300 transition-colors"
                    >
                      {t(uiLang, "clear")}
                    </button>
                  )}
                </div>
              </div>

              {/* Target Pane */}
              <div className="flex flex-col rounded-2xl bg-[#141927] border border-white/[0.08] overflow-hidden">
                <div className="flex-1 min-h-0 p-4 overflow-y-auto select-text space-y-3">
                  {loading ? (
                    <div className="space-y-2.5 pt-1">
                      <div className="h-4 w-11/12 rounded bg-slate-700/60 shimmer-line" />
                      <div className="h-4 w-4/5 rounded bg-slate-700/50 shimmer-line" />
                      <div className="h-4 w-3/5 rounded bg-slate-700/40 shimmer-line" />
                    </div>
                  ) : error ? (
                    <div className="flex items-start gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  ) : result?.translated_text ? (
                    <>
                      <p className="text-sm leading-relaxed text-slate-50 whitespace-pre-wrap break-words">
                        {result.translated_text}
                      </p>

                      {/* Dictionary / Alternative Meanings Section */}
                      {result.dict_entries && result.dict_entries.length > 0 && (
                        <div className="pt-3 border-t border-white/[0.07] space-y-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                            {t(uiLang, "dictTitle")}
                          </div>
                          {result.dict_entries.map((entry, idx) => (
                            <div
                              key={`${entry.pos}-${idx}`}
                              className="flex items-baseline gap-2 flex-wrap text-xs"
                            >
                              <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-400/25 font-medium text-[11px]">
                                {formatPosLabel(entry.pos, uiLang)}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {entry.terms.map((term) => (
                                  <button
                                    key={term}
                                    type="button"
                                    onClick={() =>
                                      handleCopy(term, `dict-${term}`)
                                    }
                                    className="px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-sky-500/20 text-slate-200 hover:text-sky-200 border border-white/[0.07] transition-colors"
                                  >
                                    {term}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">
                      {t(uiLang, "translationPlaceholder")}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between px-3.5 py-2 border-t border-white/[0.06] bg-white/[0.015]">
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    {result?.cached ? (
                      <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                        <Zap className="w-3.5 h-3.5" />
                        {t(uiLang, "cachedBadge")} · {result.latency_ms}ms
                      </span>
                    ) : result ? (
                      <span>
                        {result.provider.toUpperCase()} · {result.latency_ms}ms
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {settings.provider.toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleToggleStar}
                      disabled={!result?.translated_text}
                      title={
                        isCurrentStarred
                          ? t(uiLang, "removeVocab")
                          : t(uiLang, "saveVocab")
                      }
                      className={`p-1.5 rounded-lg border transition-colors disabled:opacity-40 ${
                        isCurrentStarred
                          ? "bg-amber-500/20 text-amber-300 border-amber-400/35"
                          : "bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-amber-300 border-white/[0.08]"
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={isCurrentStarred ? "currentColor" : "none"}
                      />
                    </button>

                    <button
                      onClick={() =>
                        handleCopy(result?.translated_text || "", "main-copy")
                      }
                      disabled={!result?.translated_text}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                        copiedId === "main-copy"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : "bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-400/25 disabled:opacity-40"
                      }`}
                    >
                      {copiedId === "main-copy" ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          {t(uiLang, "copied")}
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          {t(uiLang, "copyTranslation")}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "vocab" && (
          <div className="h-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={vocabQuery}
                  onChange={(e) => setVocabQuery(e.target.value)}
                  placeholder={t(uiLang, "vocabSearchPlaceholder")}
                  className="w-full bg-[#111520] border border-white/[0.08] rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
                />
              </div>

              <button
                onClick={handleExportCsv}
                disabled={vocab.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-amber-500/20 to-sky-500/20 hover:from-amber-500/30 hover:to-sky-500/30 text-amber-200 border border-amber-400/30 disabled:opacity-40 transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                {t(uiLang, "exportAnkiCsv")}
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
              {filteredVocab.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-2 text-center px-6">
                  <Star className="w-8 h-8 opacity-40 text-amber-400" />
                  <p className="text-xs max-w-sm leading-relaxed">
                    {t(uiLang, "vocabEmpty")}
                  </p>
                </div>
              ) : (
                filteredVocab.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#111520] border border-white/[0.07] hover:border-amber-400/25 transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px]">
                        <Star
                          className="w-3.5 h-3.5 text-amber-400"
                          fill="currentColor"
                        />
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 font-semibold">
                          {getLangShort(item.source_lang)} →{" "}
                          {getLangShort(item.target_lang)}
                        </span>
                        <span className="text-slate-500">
                          {formatTime(item.timestamp)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() =>
                            handleCopy(item.translated_text, `v-${item.id}`)
                          }
                          title={t(uiLang, "copyTranslation")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] transition-colors"
                        >
                          {copiedId === `v-${item.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() => {
                            setSourceText(item.source_text);
                            setSourceLang(item.source_lang || "auto");
                            setTargetLang(item.target_lang || "smart");
                            setTab("translator");
                          }}
                          title={t(uiLang, "openInTranslator")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            invoke<VocabItem[]>("delete_vocab_item", {
                              id: item.id,
                            })
                              .then(setVocab)
                              .catch(() => {})
                          }
                          title={t(uiLang, "deleteItem")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 select-text">
                      <p className="text-xs font-medium text-slate-200 whitespace-pre-wrap">
                        {item.source_text}
                      </p>
                      <p className="text-xs text-sky-200 whitespace-pre-wrap">
                        {item.translated_text}
                      </p>
                    </div>

                    {item.pos_summary && (
                      <p className="text-[11px] text-slate-400 border-t border-white/[0.05] pt-1.5 select-text">
                        {item.pos_summary}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "history" && (
          <div className="h-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder={t(uiLang, "historySearchPlaceholder")}
                  className="w-full bg-[#111520] border border-white/[0.08] rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
                />
              </div>

              <button
                onClick={() =>
                  invoke("clear_history")
                    .then(() => setHistory([]))
                    .catch(() => {})
                }
                disabled={history.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t(uiLang, "clearHistory")}
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
              {filteredHistory.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-2">
                  <Clock className="w-8 h-8 opacity-40" />
                  <p className="text-xs">{t(uiLang, "historyEmpty")}</p>
                </div>
              ) : (
                filteredHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#111520] border border-white/[0.07] hover:border-white/[0.14] transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 font-semibold">
                          {getLangShort(item.source_lang)} →{" "}
                          {getLangShort(item.target_lang)}
                        </span>
                        <span className="text-slate-500 uppercase">
                          {item.provider}
                        </span>
                        <span className="text-slate-500">
                          {formatTime(item.timestamp)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() =>
                            handleCopy(item.translated_text, item.id)
                          }
                          title={t(uiLang, "copyTranslation")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] transition-colors"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() => {
                            setSourceText(item.source_text);
                            setSourceLang(item.source_lang || "auto");
                            setTargetLang(item.target_lang || "smart");
                            setTab("translator");
                          }}
                          title={t(uiLang, "openInTranslator")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            invoke<HistoryItem[]>("delete_history_item", {
                              id: item.id,
                            })
                              .then(setHistory)
                              .catch(() => {})
                          }
                          title={t(uiLang, "deleteItem")}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 select-text">
                      <p className="text-xs text-slate-400 line-clamp-3 whitespace-pre-wrap">
                        {item.source_text}
                      </p>
                      <p className="text-xs text-slate-100 line-clamp-3 whitespace-pre-wrap">
                        {item.translated_text}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "settings" && (
          <div className="h-full overflow-y-auto pr-1 space-y-4">
            {/* Shortcut Section */}
            <section className="p-4 rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300 uppercase tracking-wider">
                <Keyboard className="w-4 h-4" />
                {t(uiLang, "shortcutSection")}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {t(uiLang, "globalShortcutLabel")}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      recordingField === "shortcut"
                        ? t(uiLang, "recordShortcut")
                        : draftSettings.shortcut
                    }
                    onFocus={() => setRecordingField("shortcut")}
                    onBlur={() => setRecordingField(null)}
                    onKeyDown={(e) => handleShortcutKeyDown("shortcut", e)}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-mono border focus:outline-none cursor-pointer transition-colors ${
                      recordingField === "shortcut"
                        ? "bg-sky-500/15 border-sky-400 text-sky-200"
                        : "bg-[#181E2E] border-white/10 text-slate-100"
                    }`}
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t(uiLang, "globalShortcutHint")}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {t(uiLang, "ocrShortcutLabel")}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      recordingField === "ocr_shortcut"
                        ? t(uiLang, "recordShortcut")
                        : draftSettings.ocr_shortcut
                    }
                    onFocus={() => setRecordingField("ocr_shortcut")}
                    onBlur={() => setRecordingField(null)}
                    onKeyDown={(e) => handleShortcutKeyDown("ocr_shortcut", e)}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-mono border focus:outline-none cursor-pointer transition-colors ${
                      recordingField === "ocr_shortcut"
                        ? "bg-indigo-500/15 border-indigo-400 text-indigo-200"
                        : "bg-[#181E2E] border-white/10 text-slate-100"
                    }`}
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t(uiLang, "ocrShortcutHint")}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {t(uiLang, "writebackShortcutLabel")}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      recordingField === "writeback_shortcut"
                        ? t(uiLang, "recordShortcut")
                        : draftSettings.writeback_shortcut
                    }
                    onFocus={() => setRecordingField("writeback_shortcut")}
                    onBlur={() => setRecordingField(null)}
                    onKeyDown={(e) =>
                      handleShortcutKeyDown("writeback_shortcut", e)
                    }
                    className={`w-full px-3 py-2 rounded-xl text-xs font-mono border focus:outline-none cursor-pointer transition-colors ${
                      recordingField === "writeback_shortcut"
                        ? "bg-emerald-500/15 border-emerald-400 text-emerald-200"
                        : "bg-[#181E2E] border-white/10 text-slate-100"
                    }`}
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t(uiLang, "writebackShortcutHint")}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {t(uiLang, "defaultTargetLabel")}
                  </label>
                  <select
                    value={draftSettings.default_target}
                    onChange={(e) =>
                      setDraftSettings((d) => ({
                        ...d,
                        default_target: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl text-xs bg-[#181E2E] border border-white/10 text-slate-100 focus:outline-none focus:border-sky-400"
                  >
                    <option value="smart">{t(uiLang, "smartTarget")}</option>
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {uiLang === "tr" ? l.labelTr : l.labelEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftSettings.auto_copy_on_shortcut}
                    onChange={(e) =>
                      setDraftSettings((d) => ({
                        ...d,
                        auto_copy_on_shortcut: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-white/20 bg-[#181E2E] accent-sky-500"
                  />
                  <div>
                    <span className="block text-xs font-medium text-slate-200">
                      {t(uiLang, "autoCopyLabel")}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {t(uiLang, "autoCopyHint")}
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftSettings.double_ctrl_c}
                    onChange={(e) =>
                      setDraftSettings((d) => ({
                        ...d,
                        double_ctrl_c: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-white/20 bg-[#181E2E] accent-sky-500"
                  />
                  <div>
                    <span className="block text-xs font-medium text-slate-200">
                      {t(uiLang, "doubleCtrlCLabel")}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {t(uiLang, "doubleCtrlCHint")}
                    </span>
                  </div>
                </label>
              </div>
            </section>

            {/* Translation Engine Section */}
            <section className="p-4 rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300 uppercase tracking-wider">
                <Sparkles className="w-4 h-4" />
                {t(uiLang, "engineSection")}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  {t(uiLang, "providerLabel")}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: "free", label: t(uiLang, "providerFree") },
                      { id: "deepl", label: t(uiLang, "providerDeepl") },
                      { id: "openai", label: t(uiLang, "providerOpenai") },
                    ] as { id: TranslationProvider; label: string }[]
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setDraftSettings((d) => ({ ...d, provider: p.id }))
                      }
                      className={`px-3 py-2.5 rounded-xl text-left text-xs font-medium border transition-all ${
                        draftSettings.provider === p.id
                          ? "bg-sky-500/15 border-sky-400/50 text-sky-200"
                          : "bg-[#181E2E] border-white/[0.07] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {draftSettings.provider === "deepl" && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(uiLang, "deeplKeyLabel")}
                    </label>
                    <input
                      type="password"
                      value={draftSettings.deepl_api_key}
                      onChange={(e) =>
                        setDraftSettings((d) => ({
                          ...d,
                          deepl_api_key: e.target.value,
                        }))
                      }
                      placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"
                      className="w-full px-3 py-2 rounded-xl text-xs bg-[#181E2E] border border-white/10 text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.deepl_use_pro}
                      onChange={(e) =>
                        setDraftSettings((d) => ({
                          ...d,
                          deepl_use_pro: e.target.checked,
                        }))
                      }
                      className="accent-sky-500"
                    />
                    {t(uiLang, "deeplProLabel")}
                  </label>
                </div>
              )}

              {draftSettings.provider === "openai" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="md:col-span-2">
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(uiLang, "openaiUrlLabel")}
                    </label>
                    <input
                      type="text"
                      value={draftSettings.openai_base_url}
                      onChange={(e) =>
                        setDraftSettings((d) => ({
                          ...d,
                          openai_base_url: e.target.value,
                        }))
                      }
                      placeholder="https://api.openai.com/v1/chat/completions"
                      className="w-full px-3 py-2 rounded-xl text-xs bg-[#181E2E] border border-white/10 text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(uiLang, "openaiKeyLabel")}
                    </label>
                    <input
                      type="password"
                      value={draftSettings.openai_api_key}
                      onChange={(e) =>
                        setDraftSettings((d) => ({
                          ...d,
                          openai_api_key: e.target.value,
                        }))
                      }
                      placeholder="sk-..."
                      className="w-full px-3 py-2 rounded-xl text-xs bg-[#181E2E] border border-white/10 text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(uiLang, "openaiModelLabel")}
                    </label>
                    <input
                      type="text"
                      value={draftSettings.openai_model}
                      onChange={(e) =>
                        setDraftSettings((d) => ({
                          ...d,
                          openai_model: e.target.value,
                        }))
                      }
                      placeholder="gpt-4o-mini"
                      className="w-full px-3 py-2 rounded-xl text-xs bg-[#181E2E] border border-white/10 text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Cache & Save Footer */}
            <section className="p-4 rounded-2xl bg-[#111520] border border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <Database className="w-4 h-4 text-amber-300" />
                  <span>{t(uiLang, "cacheCountLabel")}</span>
                  <span className="font-mono font-semibold text-white">
                    {cacheSize}
                  </span>
                </div>
                <button
                  onClick={handleClearCache}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] transition-colors"
                >
                  {t(uiLang, "clearCacheBtn")}
                </button>
              </div>

              <button
                onClick={handleSaveSettings}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white shadow-md shadow-sky-500/20 transition-all"
              >
                <Save className="w-3.5 h-3.5" />
                {t(uiLang, "saveSettings")}
              </button>
            </section>
          </div>
        )}
      </main>

      {/* Subtle Bottom Status Bar */}
      <footer className="px-5 py-2 border-t border-white/[0.06] bg-[#0B0E16] flex items-center justify-between gap-3 text-[11px] text-slate-500">
        <span className="truncate">{t(uiLang, "trayHint")}</span>
        {toast && (
          <span
            className={`shrink-0 max-w-md truncate px-2.5 py-0.5 rounded-full font-medium ${
              toast.type === "ok"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
            }`}
          >
            {toast.msg}
          </span>
        )}
      </footer>
    </div>
  );
};
