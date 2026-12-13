import React, { useMemo } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { MainView } from "./components/MainView";
import { PopupView } from "./components/PopupView";
import { OcrOverlayView } from "./components/OcrOverlayView";

export const App: React.FC = () => {
  const windowLabel = useMemo(() => {
    try {
      return getCurrentWebviewWindow().label;
    } catch {
      return "main";
    }
  }, []);

  if (windowLabel === "popup") {
    return <PopupView />;
  }

  if (windowLabel === "ocr") {
    return <OcrOverlayView />;
  }

  return <MainView />;
};

export default App;
