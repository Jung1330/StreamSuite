import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DownloadDialogWindow } from "./components/DownloadDialogWindow";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const dialogMode = params.get("dialog");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {dialogMode === "prompt" || dialogMode === "progress" ? (
      <DownloadDialogWindow />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
