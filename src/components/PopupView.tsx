import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  Copy,
  Maximize2,
  Pin,
  PinOff,
  Star,
  X,
  Zap,
  AlertCircle,
} from "lucide-react";
import {
  AppSettings,
  LANGUAGES,
  PopupTriggerPayload,
  ToggleVocabResponse,
  TranslateResponse,
  UiLang,
  VocabItem,
  buildPosSummary,
  formatPosLabel,
  getLangShort,
} from "../types";
import { t } from "../i18n";

export const PopupView: React.FC = () => {
  const [uiLang, setUiLang] = useState<UiLang>("tr");
  const [sourceText, setSourceText] = useState("");
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("smart");
  const [result, setResult] = useState<TranslateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [copied, setCopied] = useState(false);
  const [vocabItems, setVocabItems] = useState<VocabItem[]>([]);

  const pinnedRef = useRef(false);
  const openedAtRef = useRef<number>(0);
  const latestReqRef = useRef<number>(0);

  useEffect(() => {
    pinnedRef.current = pinned;
  }, [pinned]);

  const refreshVocab = useCallback(() => {
    invoke<VocabItem[]>("get_vocab")
      .then(setVocabItems)
      .catch(() => {});
  }, []);

  // Load initial settings & vocab
  useEffect(() => {
    invoke<AppSettings>("get_settings")
      .then((s) => {
        setUiLang(s.ui_lang === "en" ? "en" : "tr");
        setTargetLang(s.default_target || "smart");
      })
      .catch(() => {});
    refreshVocab();
  }, [refreshVocab]);

  const runTranslate = useCallback(
    async (text: string, src: string, tgt: string, reqToken?: number) => {
      const trimmed = text.trim();
      if (!trimmed) {
        setResult(null);
        setError(null);
        setLoading(false);
        return;
      }

      const token = reqToken ?? ++latestReqRef.current;
      latestReqRef.current = token;
      setLoading(true);
      setError(null);

      try {
        const res = await invoke<TranslateResponse>("translate_text", {
          req: {
            text: trimmed,
            source_lang: src,
            target_lang: tgt,
            save_history: true,
          },
        });
        if (latestReqRef.current === token) {
          setResult(res);
          setLoading(false);
        }
      } catch (err) {
        if (latestReqRef.current === token) {
          setError(String(err));
          setResult(null);
          setLoading(false);
        }
      }
    },
    []
  );

  // Listen for popup-translate, settings-updated, vocab-updated events
  useEffect(() => {
    let unlistenTrigger: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;
    let unlistenVocab: (() => void) | undefined;

    listen<PopupTriggerPayload>("popup-translate", (event) => {
      openedAtRef.current = Date.now();
      const incomingText = event.payload.text || "";
      setSourceText(incomingText);
      setCopied(false);

      invoke<AppSettings>("get_settings")
        .then((s) => {
          const defaultTgt = s.default_target || "smart";
          setUiLang(s.ui_lang === "en" ? "en" : "tr");
          setSourceLang("auto");
          setTargetLang(defaultTgt);
          runTranslate(
            incomingText,
            "auto",
            defaultTgt,
            event.payload.request_id
          );
        })
        .catch(() => {
          runTranslate(incomingText, "auto", "smart", event.payload.request_id);
        });
    }).then((fn) => {
      unlistenTrigger = fn;
    });

    listen<AppSettings>("settings-updated", (event) => {
      setUiLang(event.payload.ui_lang === "en" ? "en" : "tr");
    }).then((fn) => {
      unlistenSettings = fn;
    });

    listen("vocab-updated", () => {
      refreshVocab();
    }).then((fn) => {
      unlistenVocab = fn;
    });

    return () => {
      unlistenTrigger?.();
      unlistenSettings?.();
      unlistenVocab?.();
    };
  }, [runTranslate, refreshVocab]);

  const dismissPopup = useCallback(() => {
    invoke("hide_popup").catch(() => {});
  }, []);

  // Dismiss on Escape or window blur (if not pinned)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pinnedRef.current) {
        dismissPopup();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const win = getCurrentWebviewWindow();
    let unlistenFocus: (() => void) | undefined;
    win
      .onFocusChanged(({ payload: focused }) => {
        if (!focused && !pinnedRef.current) {
          if (Date.now() - openedAtRef.current > 220) {
            dismissPopup();
          }
        }
      })
      .then((fn) => {
        unlistenFocus = fn;
      });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlistenFocus?.();
    };
  }, [dismissPopup]);

  const isStarred =
    !!result &&
    vocabItems.some(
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
      setVocabItems(resp.items);
    } catch {
      // ignore
    }
  };

  const handleCopy = async (textToCopy?: string) => {
    const val = textToCopy ?? result?.translated_text;
    if (!val) return;
    try {
      await invoke("copy_to_clipboard", { text: val });
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleSwap = () => {
    const currentSrc =
      sourceLang === "auto"
        ? result?.detected_source_lang || "en"
        : sourceLang;
    const currentTgt =
      targetLang === "smart" ? result?.target_lang || "tr" : targetLang;

    const nextText = result?.translated_text || sourceText;
    setSourceText(nextText);
    setSourceLang(currentTgt);
    setTargetLang(currentSrc);
    runTranslate(nextText, currentTgt, currentSrc);
  };

  const handleOpenMain = () => {
    invoke("open_main_with_text", {
      payload: {
        text: sourceText,
        translated_text: result?.translated_text || "",
        source_lang: sourceLang,
        target_lang: result?.target_lang || targetLang,
      },
    }).catch(() => {});
  };

  const handleSourceLangChange = (next: string) => {
    setSourceLang(next);
    runTranslate(sourceText, next, targetLang);
  };

  const handleTargetLangChange = (next: string) => {
    setTargetLang(next);
    runTranslate(sourceText, sourceLang, next);
  };

  return (
    <div className="h-screen w-screen p-1.5 select-none bg-transparent">
      <div className="h-full w-full flex flex-col rounded-2xl bg-[#0D111A]/95 border border-white/10 shadow-[0_14px_40px_rgba(0,0,0,0.65)] overflow-hidden backdrop-blur-xl">
        {/* Top Luminous Accent Strip */}
        <div className="h-[2px] w-full bg-gradient-to-r from-sky-400 via-indigo-500 to-sky-400 opacity-90" />

        {/* Draggable Compact Header */}
        <div
          data-tauri-drag-region
          className="flex items-center justify-between px-3 py-2 border-b border-white/[0.07] bg-white/[0.02] cursor-grab active:cursor-grabbing"
        >
          <div className="flex items-center gap-1.5" data-tauri-drag-region>
            <img
              src="/icon.png"
              alt="StreamTranslate"
              className="w-4 h-4 rounded-md pointer-events-none"
            />
            <select
              value={sourceLang}
              onChange={(e) => handleSourceLangChange(e.target.value)}
              className="bg-[#161C2C] hover:bg-[#1E263B] text-[11px] font-medium text-slate-200 rounded-md px-1.5 py-0.5 border border-white/10 focus:outline-none focus:border-sky-400/60 cursor-pointer"
            >
              <option value="auto">
                {result?.detected_source_lang && sourceLang === "auto"
                  ? `AUTO (${getLangShort(result.detected_source_lang)})`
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
              className="p-1 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] transition-colors"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <select
              value={targetLang}
              onChange={(e) => handleTargetLangChange(e.target.value)}
              className="bg-[#161C2C] hover:bg-[#1E263B] text-[11px] font-medium text-sky-300 rounded-md px-1.5 py-0.5 border border-sky-500/30 focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              <option value="smart">
                {targetLang === "smart" && result?.target_lang
                  ? `SMART → ${getLangShort(result.target_lang)}`
                  : t(uiLang, "smartTarget")}
              </option>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {uiLang === "tr" ? l.labelTr : l.labelEn}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              onClick={handleToggleStar}
              disabled={!result?.translated_text || loading}
              title={
                isStarred ? t(uiLang, "removeVocab") : t(uiLang, "saveVocab")
              }
              className={`p-1 rounded-md transition-colors disabled:opacity-35 ${
                isStarred
                  ? "text-amber-300 bg-amber-500/20"
                  : "text-slate-400 hover:text-amber-300 hover:bg-white/[0.06]"
              }`}
            >
              <Star
                className="w-3.5 h-3.5"
                fill={isStarred ? "currentColor" : "none"}
              />
            </button>
            <button
              onClick={() => setPinned((p) => !p)}
              title={pinned ? t(uiLang, "unpinWindow") : t(uiLang, "pinWindow")}
              className={`p-1 rounded-md transition-colors ${
                pinned
                  ? "text-sky-300 bg-sky-500/20"
                  : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]"
              }`}
            >
              {pinned ? (
                <Pin className="w-3.5 h-3.5" />
              ) : (
                <PinOff className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              onClick={handleOpenMain}
              title={t(uiLang, "openInMain")}
              className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={dismissPopup}
              title={t(uiLang, "close")}
              className="p-1 rounded-md text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 flex flex-col min-h-0 px-3.5 py-2.5 gap-2 overflow-hidden">
          {sourceText ? (
            <>
              {/* Compact Source Preview */}
              <div className="text-[11px] leading-relaxed text-slate-400 line-clamp-2 pb-1.5 border-b border-white/[0.06] select-text">
                {sourceText}
              </div>

              {/* Translated Text + Dictionary Area */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-1 select-text space-y-2.5">
                {loading ? (
                  <div className="space-y-2 pt-1">
                    <div className="h-3.5 w-11/12 rounded bg-slate-700/60 shimmer-line" />
                    <div className="h-3.5 w-4/5 rounded bg-slate-700/50 shimmer-line" />
                    <div className="h-3.5 w-2/3 rounded bg-slate-700/40 shimmer-line" />
                  </div>
                ) : error ? (
                  <div className="flex items-start gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                ) : (
                  <>
                    <p className="text-[13.5px] leading-relaxed text-slate-50 font-normal whitespace-pre-wrap break-words">
                      {result?.translated_text}
                    </p>

                    {/* Compact Dictionary & Multi-Meaning Mode */}
                    {result?.dict_entries && result.dict_entries.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          <BookOpen className="w-3 h-3 text-indigo-400" />
                          {t(uiLang, "dictTitle")}
                        </div>
                        {result.dict_entries.map((entry, idx) => (
                          <div
                            key={`${entry.pos}-${idx}`}
                            className="flex items-baseline gap-1.5 flex-wrap text-[11px]"
                          >
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/25 font-medium text-[10px]">
                              {formatPosLabel(entry.pos, uiLang)}
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {entry.terms.map((term) => (
                                <button
                                  key={term}
                                  type="button"
                                  onClick={() => handleCopy(term)}
                                  title={t(uiLang, "copyTranslation")}
                                  className="px-1.5 py-0.5 rounded bg-white/[0.04] hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border border-white/[0.06] transition-colors"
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
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center px-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                {t(uiLang, "emptyClipboard")}
              </p>
            </div>
          )}
        </div>

        {/* Compact Footer */}
        <div className="flex items-center justify-between px-3 py-1.5 border-t border-white/[0.06] bg-white/[0.015]">
          <div className="flex items-center gap-2 text-[10.5px] text-slate-500">
            {result?.cached ? (
              <span className="inline-flex items-center gap-0.5 text-amber-300/90 font-medium">
                <Zap className="w-3 h-3" />
                {t(uiLang, "cachedBadge")} · {result.latency_ms}ms
              </span>
            ) : result ? (
              <span>
                {result.provider.toUpperCase()} · {result.latency_ms}ms
              </span>
            ) : (
              <span>
                {pinned ? t(uiLang, "pinnedStatus") : t(uiLang, "escToClose")}
              </span>
            )}
          </div>

          <button
            onClick={() => handleCopy()}
            disabled={!result?.translated_text || loading}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
              copied
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-400/25 disabled:opacity-40 disabled:cursor-not-allowed"
            }`}
          >
            {copied ? (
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
  );
};
