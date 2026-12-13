import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getTranslations } from "./i18n";
import { Lang, TabId } from "./types";
import { Sidebar } from "./components/Sidebar";
import { MergeTab } from "./components/MergeTab";
import { SplitTab } from "./components/SplitTab";
import { OrganizeTab } from "./components/OrganizeTab";
import { CompressTab } from "./components/CompressTab";
import { ImagesToPdfTab } from "./components/ImagesToPdfTab";
import { PdfToImagesTab } from "./components/PdfToImagesTab";
import { WatermarkTab } from "./components/WatermarkTab";
import { ProtectTab } from "./components/ProtectTab";

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("merge");
  const [lang, setLang] = useState<Lang>("tr");
  const [isDragging, setIsDragging] = useState(false);

  const dropHandlerRef = useRef<((paths: string[]) => void) | null>(null);
  const registerDropHandler = useCallback((handler: (paths: string[]) => void) => {
    dropHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!active) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setIsDragging(true);
        } else if (payload.type === "leave") {
          setIsDragging(false);
        } else if (payload.type === "drop") {
          setIsDragging(false);
          if (payload.paths.length > 0 && dropHandlerRef.current) {
            dropHandlerRef.current(payload.paths);
          }
        }
      })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const t = getTranslations(lang);
  const tabMeta = t.tabs[activeTab];

  return (
    <div className="h-screen w-screen flex bg-surface-950 text-slate-100 overflow-hidden">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        lang={lang}
        onChangeLang={setLang}
        t={t}
      />

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Tool Header */}
        <header className="px-8 pt-7 pb-5 border-b border-surface-800/80 shrink-0">
          <h2 className="text-xl font-bold tracking-tight text-white">
            {tabMeta.title}
          </h2>
          <p className="text-sm text-slate-400 mt-1">{tabMeta.desc}</p>
        </header>

        {/* Active Tab Workspace */}
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <div className="max-w-4xl mx-auto">
            {activeTab === "merge" && (
              <MergeTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "split" && (
              <SplitTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "organize" && (
              <OrganizeTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "compress" && (
              <CompressTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "images" && (
              <ImagesToPdfTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "pdfToImages" && (
              <PdfToImagesTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "watermark" && (
              <WatermarkTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
            {activeTab === "protect" && (
              <ProtectTab
                t={t}
                isDragging={isDragging}
                registerDropHandler={registerDropHandler}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
