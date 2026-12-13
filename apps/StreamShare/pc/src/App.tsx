import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { QRCodeSVG } from "qrcode.react";
import {
  Wifi,
  Smartphone,
  Monitor,
  QrCode,
  RefreshCw,
  Settings,
  Send,
  FolderUp,
  FileUp,
  Clipboard,
  Copy,
  Check,
  ShieldCheck,
  Globe,
  Plus,
  Trash2,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  Link2,
  Zap,
} from "lucide-react";
import { Lang, translations } from "./i18n";
import {
  ClipboardItem,
  LocalDeviceInfo,
  PeerDevice,
  PendingTransferRequest,
  TransferProgressEvent,
  WebDropFile,
} from "./types";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatEta(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return `${m}m ${s}s`;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("tr");
  const t = translations[lang];

  const [localInfo, setLocalInfo] = useState<LocalDeviceInfo | null>(null);
  const [peers, setPeers] = useState<PeerDevice[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<Record<string, TransferProgressEvent>>({});
  const [clipboardHistory, setClipboardHistory] = useState<ClipboardItem[]>([]);
  const [webdropFiles, setWebdropFiles] = useState<WebDropFile[]>([]);

  const [manualAddr, setManualAddr] = useState("");
  const [manualPin, setManualPin] = useState("");
  const [peerPins, setPeerPins] = useState<Record<string, string>>({});
  const [zipFolder, setZipFolder] = useState(false);
  const [clipText, setClipText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);

  const [showQr, setShowQr] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsName, setSettingsName] = useState("");
  const [settingsSaveDir, setSettingsSaveDir] = useState("");
  const [settingsAutoAccept, setSettingsAutoAccept] = useState(true);

  const [pendingReq, setPendingReq] = useState<PendingTransferRequest | null>(null);
  const [trustOnAccept, setTrustOnAccept] = useState(false);

  const [pinModalAction, setPinModalAction] = useState<((pin: string) => void) | null>(null);
  const [pinModalInput, setPinModalInput] = useState("");

  const showToast = (msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshState = async () => {
    try {
      const info = await invoke<LocalDeviceInfo>("get_local_info");
      setLocalInfo(info);
      setSettingsName(info.name);
      setSettingsSaveDir(info.save_dir);
      setSettingsAutoAccept(info.auto_accept_trusted);

      const p = await invoke<PeerDevice[]>("get_peers");
      setPeers(p);
      const wf = await invoke<WebDropFile[]>("get_webdrop_files");
      setWebdropFiles(wf);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    refreshState();

    const unlisteners: Array<() => void> = [];
    listen<PeerDevice[]>("peers-updated", (ev) => {
      setPeers(ev.payload);
    }).then((u) => unlisteners.push(u));

    listen<TransferProgressEvent>("transfer-progress", (ev) => {
      const key = `${ev.payload.transfer_id}:${ev.payload.file_id}`;
      setTransfers((prev) => ({ ...prev, [key]: ev.payload }));
    }).then((u) => unlisteners.push(u));

    listen<PendingTransferRequest>("incoming-transfer-request", (ev) => {
      setTrustOnAccept(false);
      setPendingReq(ev.payload);
    }).then((u) => unlisteners.push(u));

    listen<{ sender_name: string; text: string }>("clipboard-received", (ev) => {
      const item: ClipboardItem = {
        id: `${Date.now()}-${Math.random()}`,
        sender_name: ev.payload.sender_name,
        text: ev.payload.text,
        timestamp: new Date().toLocaleTimeString(),
        direction: "in",
      };
      setClipboardHistory((prev) => [item, ...prev].slice(0, 30));
      navigator.clipboard?.writeText(ev.payload.text).catch(() => {});
    }).then((u) => unlisteners.push(u));

    const poll = setInterval(async () => {
      try {
        const [info, p] = await Promise.all([
          invoke<LocalDeviceInfo>("get_local_info"),
          invoke<PeerDevice[]>("get_peers"),
        ]);
        setLocalInfo(info);
        setPeers(p);
      } catch {
        // ignore in browser preview
      }
    }, 3000);

    return () => {
      clearInterval(poll);
      unlisteners.forEach((u) => u());
    };
  }, []);

  const selectedPeer = peers.find((p) => p.device_id === selectedPeerId) || null;

  const handleRotatePin = async () => {
    try {
      const updated = await invoke<LocalDeviceInfo>("rotate_pin");
      setLocalInfo(updated);
    } catch (e) {
      showToast(String(e), "err");
    }
  };

  const handleManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualAddr.trim() || !manualPin.trim()) return;
    try {
      const peer = await invoke<PeerDevice>("pair_manual_peer", {
        address: manualAddr.trim(),
        pin: manualPin.trim(),
      });
      setPeers((prev) => {
        const filtered = prev.filter((p) => p.device_id !== peer.device_id);
        return [peer, ...filtered];
      });
      setSelectedPeerId(peer.device_id);
      setManualAddr("");
      setManualPin("");
      showToast(`${t.pairSuccess}: ${peer.name}`, "ok");
    } catch (err) {
      showToast(`${t.pairError}: ${err}`, "err");
    }
  };

  const ensurePeerPin = (peer: PeerDevice): string => {
    return peer.pin || peerPins[peer.device_id] || "";
  };

  const runWithPeerPin = (peer: PeerDevice, action: (pin: string) => void) => {
    const existing = ensurePeerPin(peer);
    if (peer.session_token || existing.length === 4) {
      action(existing);
    } else {
      setPinModalInput(existing);
      setPinModalAction(() => action);
    }
  };

  const handleSendFiles = async () => {
    if (!selectedPeer) return;
    const selected = await open({ multiple: true, directory: false });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length === 0) return;

    runWithPeerPin(selectedPeer, async (pin) => {
      try {
        await invoke("send_files", {
          peerId: selectedPeer.device_id,
          paths,
          pin,
          zipFolders: false,
        });
      } catch (err) {
        if (String(err).includes("401")) {
          setPeerPins((prev) => ({ ...prev, [selectedPeer.device_id]: "" }));
        }
        showToast(String(err), "err");
      }
    });
  };

  const handleSendFolder = async () => {
    if (!selectedPeer) return;
    const selected = await open({ multiple: false, directory: true });
    if (!selected || Array.isArray(selected)) return;

    runWithPeerPin(selectedPeer, async (pin) => {
      try {
        await invoke("send_files", {
          peerId: selectedPeer.device_id,
          paths: [selected],
          pin,
          zipFolders: zipFolder,
        });
      } catch (err) {
        if (String(err).includes("401")) {
          setPeerPins((prev) => ({ ...prev, [selectedPeer.device_id]: "" }));
        }
        showToast(String(err), "err");
      }
    });
  };

  const handleSendClipboard = async () => {
    if (!selectedPeer || !clipText.trim()) return;
    const text = clipText.trim();
    runWithPeerPin(selectedPeer, async (pin) => {
      try {
        await invoke("send_clipboard", {
          peerId: selectedPeer.device_id,
          text,
          pin,
        });
        setClipboardHistory((prev) => [
          {
            id: `${Date.now()}`,
            sender_name: selectedPeer.name,
            text,
            timestamp: new Date().toLocaleTimeString(),
            direction: "out",
          },
          ...prev,
        ]);
        setClipText("");
        showToast(t.completed, "ok");
      } catch (err) {
        if (String(err).includes("401")) {
          setPeerPins((prev) => ({ ...prev, [selectedPeer.device_id]: "" }));
        }
        showToast(String(err), "err");
      }
    });
  };

  const handleDecision = async (accepted: boolean) => {
    if (!pendingReq) return;
    try {
      await invoke("respond_transfer_request", {
        transferId: pendingReq.transfer_id,
        accepted,
        trustSender: accepted && trustOnAccept,
      });
      setPendingReq(null);
      refreshState();
    } catch (err) {
      showToast(String(err), "err");
    }
  };

  const handleAddWebDropFile = async () => {
    const selected = await open({ multiple: true, directory: false });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    try {
      const updated = await invoke<WebDropFile[]>("add_webdrop_files", { paths });
      setWebdropFiles(updated);
    } catch (err) {
      showToast(String(err), "err");
    }
  };

  const handleRemoveWebDropFile = async (id: string) => {
    try {
      const updated = await invoke<WebDropFile[]>("remove_webdrop_file", { id });
      setWebdropFiles(updated);
    } catch (err) {
      showToast(String(err), "err");
    }
  };

  const handleChooseSaveDir = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (dir && !Array.isArray(dir)) {
      setSettingsSaveDir(dir);
    }
  };

  const handleSaveSettings = async () => {
    try {
      const updated = await invoke<LocalDeviceInfo>("update_settings", {
        name: settingsName.trim(),
        saveDir: settingsSaveDir.trim(),
        autoAcceptTrusted: settingsAutoAccept,
      });
      setLocalInfo(updated);
      setShowSettings(false);
      showToast(t.completed, "ok");
    } catch (err) {
      showToast(String(err), "err");
    }
  };

  const transferList = Object.values(transfers).reverse();

  return (
    <div className="min-h-screen bg-stream-bg text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="h-16 border-b border-stream-border bg-stream-surface/90 backdrop-blur px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-stream-cyan to-stream-violet flex items-center justify-center shadow-lg">
            <Zap className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-lg tracking-tight">StreamShare</h1>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-stream-emerald/15 text-stream-emerald border border-stream-emerald/30">
                {t.offlineBadge}
              </span>
            </div>
            <p className="text-xs text-slate-400">{t.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {localInfo && (
            <div className="hidden md:flex items-center gap-3 bg-stream-card border border-stream-border rounded-xl px-3.5 py-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-slate-300">
                <Wifi className="w-3.5 h-3.5 text-stream-cyan" />
                <span className="font-mono">
                  {localInfo.ip}:{localInfo.port}
                </span>
              </div>
              <div className="h-4 w-px bg-stream-border" />
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">PIN:</span>
                <span className="font-mono font-bold text-stream-cyan tracking-widest">
                  {localInfo.pin}
                </span>
                <button
                  onClick={handleRotatePin}
                  title={t.rotatePin}
                  className="p-1 hover:bg-stream-border/60 rounded-lg text-slate-400 hover:text-white transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <button
            onClick={() => setShowQr(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stream-cyan/15 hover:bg-stream-cyan/25 text-stream-cyan border border-stream-cyan/30 text-xs font-medium transition"
          >
            <QrCode className="w-4 h-4" />
            <span>{t.showQr}</span>
          </button>

          <button
            onClick={() => setLang(lang === "tr" ? "en" : "tr")}
            className="px-2.5 py-2 rounded-xl bg-stream-card hover:bg-stream-border/60 border border-stream-border text-xs font-mono font-semibold text-slate-200 transition"
          >
            {lang.toUpperCase()}
          </button>

          <button
            onClick={() => setShowSettings(true)}
            className="p-2 rounded-xl bg-stream-card hover:bg-stream-border/60 border border-stream-border text-slate-300 hover:text-white transition"
            title={t.settings}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 max-w-[1600px] w-full mx-auto">
        {/* Left Column: Nearby Devices & Manual Pair */}
        <section className="lg:col-span-4 flex flex-col gap-4">
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-4 flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-stream-cyan animate-pulse" />
                {t.nearbyDevices}
              </h2>
              <span className="text-[11px] text-slate-400">{peers.length}</span>
            </div>
            <p className="text-[11px] text-slate-500 mb-3">{t.scanningHint}</p>

            <div className="space-y-2 flex-1 overflow-y-auto max-h-[340px] pr-1">
              {peers.length === 0 ? (
                <div className="text-center py-10 px-4 border border-dashed border-stream-border rounded-xl">
                  <Wifi className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-300">{t.noPeers}</p>
                  <p className="text-xs text-slate-500 mt-1">{t.noPeersDesc}</p>
                </div>
              ) : (
                peers.map((peer) => {
                  const isSelected = peer.device_id === selectedPeerId;
                  return (
                    <button
                      key={peer.device_id}
                      onClick={() => setSelectedPeerId(peer.device_id)}
                      className={`w-full text-left p-3 rounded-xl border transition flex items-center gap-3 ${
                        isSelected
                          ? "bg-stream-cyan/10 border-stream-cyan/60 stream-glow"
                          : "bg-stream-card/70 border-stream-border hover:border-slate-600"
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          peer.os === "android"
                            ? "bg-stream-emerald/15 text-stream-emerald"
                            : "bg-stream-violet/15 text-stream-violet"
                        }`}
                      >
                        {peer.os === "android" ? (
                          <Smartphone className="w-5 h-5" />
                        ) : (
                          <Monitor className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm truncate">{peer.name}</p>
                          {peer.trusted && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-stream-emerald/20 text-stream-emerald">
                              {t.trusted}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-slate-400 truncate">
                          {peer.ip}:{peer.port} • {peer.os}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Manual IP:Port + PIN */}
            <form
              onSubmit={handleManualConnect}
              className="mt-4 pt-4 border-t border-stream-border space-y-2"
            >
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-stream-violet" />
                {t.manualConnect}
              </label>
              <div className="flex gap-2">
                <input
                  value={manualAddr}
                  onChange={(e) => setManualAddr(e.target.value)}
                  placeholder={t.ipPortPlaceholder}
                  className="flex-1 bg-stream-bg border border-stream-border rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-stream-cyan"
                />
                <input
                  value={manualPin}
                  onChange={(e) => setManualPin(e.target.value)}
                  placeholder="PIN"
                  maxLength={4}
                  className="w-20 bg-stream-bg border border-stream-border rounded-xl px-2.5 py-2 text-xs font-mono text-center tracking-widest focus:outline-none focus:border-stream-cyan"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-stream-violet/20 hover:bg-stream-violet/30 text-stream-violet border border-stream-violet/40 text-xs font-semibold transition"
              >
                {t.connect}
              </button>
            </form>
          </div>

          {/* WebDrop Manager */}
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-4">
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Globe className="w-4 h-4 text-stream-cyan" />
                {t.webdropTitle}
              </h2>
              <button
                onClick={handleAddWebDropFile}
                className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-stream-card hover:bg-stream-border border border-stream-border text-stream-cyan transition"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.addWebdropFile}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mb-3">{t.webdropDesc}</p>
            {webdropFiles.length === 0 ? (
              <p className="text-xs text-slate-500 italic">{t.noWebdropFiles}</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {webdropFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between bg-stream-card px-2.5 py-1.5 rounded-lg text-xs"
                  >
                    <span className="truncate flex-1 mr-2">{f.name}</span>
                    <span className="text-slate-400 font-mono mr-2">{formatBytes(f.size)}</span>
                    <button
                      onClick={() => handleRemoveWebDropFile(f.id)}
                      className="text-slate-400 hover:text-stream-rose"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Send Zone, Clipboard & Live Transfers */}
        <section className="lg:col-span-8 flex flex-col gap-4">
          {/* Send Files / Folder Card */}
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-5">
            {!selectedPeer ? (
              <div className="text-center py-8">
                <Send className="w-9 h-9 text-slate-600 mx-auto mb-2" />
                <p className="text-sm text-slate-400">{t.selectPeerFirst}</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-400">{t.selectedPeer}</p>
                    <p className="font-semibold text-base text-white flex items-center gap-2">
                      {selectedPeer.name}
                      <span className="text-xs font-mono text-slate-400">
                        ({selectedPeer.ip}:{selectedPeer.port})
                      </span>
                    </p>
                  </div>

                  {!selectedPeer.session_token && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">PIN:</span>
                      <input
                        value={peerPins[selectedPeer.device_id] ?? selectedPeer.pin ?? ""}
                        onChange={(e) =>
                          setPeerPins((prev) => ({
                            ...prev,
                            [selectedPeer.device_id]: e.target.value,
                          }))
                        }
                        maxLength={4}
                        placeholder="0000"
                        className="w-24 bg-stream-bg border border-stream-border rounded-xl px-3 py-1.5 text-xs font-mono text-center tracking-widest focus:outline-none focus:border-stream-cyan"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={handleSendFiles}
                    className="flex items-center justify-center gap-2.5 py-4 px-4 rounded-xl bg-gradient-to-r from-stream-cyan to-stream-violet text-slate-950 font-semibold text-sm hover:opacity-95 transition shadow-lg"
                  >
                    <FileUp className="w-5 h-5" />
                    {t.sendFiles}
                  </button>
                  <button
                    onClick={handleSendFolder}
                    className="flex items-center justify-center gap-2.5 py-4 px-4 rounded-xl bg-stream-card hover:bg-stream-border/70 border border-stream-border text-white font-semibold text-sm transition"
                  >
                    <FolderUp className="w-5 h-5 text-stream-cyan" />
                    {t.sendFolder}
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={zipFolder}
                    onChange={(e) => setZipFolder(e.target.checked)}
                    className="rounded border-stream-border bg-stream-bg accent-stream-cyan"
                  />
                  {t.zipFolder}
                </label>

                {/* Instant Clipboard */}
                <div className="pt-3 border-t border-stream-border">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5 mb-2">
                    <Clipboard className="w-3.5 h-3.5 text-stream-cyan" />
                    {t.clipboardTitle}
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={clipText}
                      onChange={(e) => setClipText(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSendClipboard()}
                      placeholder={t.clipboardPlaceholder}
                      className="flex-1 bg-stream-bg border border-stream-border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-stream-cyan"
                    />
                    <button
                      onClick={handleSendClipboard}
                      className="px-4 py-2 rounded-xl bg-stream-cyan/15 hover:bg-stream-cyan/25 text-stream-cyan border border-stream-cyan/30 text-xs font-semibold transition"
                    >
                      {t.sendText}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Live Transfers */}
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-5 flex-1">
            <h2 className="font-semibold text-sm mb-3">{t.transfers}</h2>
            {transferList.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">{t.noTransfers}</p>
            ) : (
              <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
                {transferList.map((tr) => (
                  <div
                    key={`${tr.transfer_id}:${tr.file_id}`}
                    className="bg-stream-card border border-stream-border rounded-xl p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {tr.direction === "send" ? (
                          <ArrowUpRight className="w-4 h-4 text-stream-cyan shrink-0" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4 text-stream-emerald shrink-0" />
                        )}
                        <span className="font-medium text-sm truncate">{tr.file_name}</span>
                        <span className="text-xs text-slate-400 shrink-0">• {tr.peer_name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-xs">
                        {tr.verified && (
                          <span className="flex items-center gap-1 text-stream-emerald bg-stream-emerald/15 px-2 py-0.5 rounded-full">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {t.shaVerified}
                          </span>
                        )}
                        <span
                          className={`font-mono font-semibold ${
                            tr.status === "completed"
                              ? "text-stream-emerald"
                              : tr.status === "failed" || tr.status === "rejected"
                              ? "text-stream-rose"
                              : "text-stream-cyan"
                          }`}
                        >
                          {tr.status === "transferring"
                            ? `${tr.percent.toFixed(1)}%`
                            : t[tr.status]}
                        </span>
                      </div>
                    </div>

                    <div className="w-full h-2 bg-stream-bg rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          tr.status === "failed" || tr.status === "rejected"
                            ? "bg-stream-rose"
                            : tr.status === "completed"
                            ? "bg-stream-emerald"
                            : "bg-gradient-to-r from-stream-cyan to-stream-violet"
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, tr.percent))}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>
                        {formatBytes(tr.bytes_transferred)} / {formatBytes(tr.total_bytes)}
                      </span>
                      <div className="flex items-center gap-3">
                        <span>{tr.speed_mbps.toFixed(1)} MB/s</span>
                        {tr.status === "transferring" && (
                          <span>
                            {t.eta}: {formatEta(tr.eta_seconds)}
                          </span>
                        )}
                      </div>
                    </div>
                    {tr.error && <p className="text-xs text-stream-rose">{tr.error}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Clipboard History */}
          {clipboardHistory.length > 0 && (
            <div className="bg-stream-surface border border-stream-border rounded-2xl p-4">
              <h2 className="font-semibold text-sm mb-2">{t.clipboardHistory}</h2>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {clipboardHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 bg-stream-card px-3 py-2 rounded-xl text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-200 truncate">{item.text}</p>
                      <p className="text-[10px] text-slate-500">
                        {item.direction === "in" ? "←" : "→"} {item.sender_name} • {item.timestamp}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(item.text);
                        setCopiedId(item.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="p-1.5 rounded-lg bg-stream-bg hover:bg-stream-border text-slate-300"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-stream-emerald" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Auto PIN Prompt Modal */}
      {pinModalAction && selectedPeer && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pinModalInput.length !== 4) return;
              const pin = pinModalInput;
              setPeerPins((prev) => ({ ...prev, [selectedPeer.device_id]: pin }));
              const act = pinModalAction;
              setPinModalAction(null);
              act(pin);
            }}
            className="bg-stream-surface border border-stream-cyan/50 rounded-2xl p-6 max-w-sm w-full space-y-4 stream-glow"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-stream-cyan">{t.pinRequiredPrompt}</h3>
              <button
                type="button"
                onClick={() => setPinModalAction(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              {selectedPeer.name} ({selectedPeer.ip}:{selectedPeer.port})
            </p>
            <input
              autoFocus
              value={pinModalInput}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                setPinModalInput(v);
              }}
              placeholder="0000"
              maxLength={4}
              className="w-full bg-stream-bg border border-stream-border rounded-xl px-4 py-3 text-center text-xl font-mono tracking-[0.5em] focus:outline-none focus:border-stream-cyan"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinModalAction(null)}
                className="px-4 py-2 rounded-xl bg-stream-card text-xs"
              >
                {t.close}
              </button>
              <button
                type="submit"
                disabled={pinModalInput.length !== 4}
                className="px-5 py-2 rounded-xl bg-stream-cyan text-slate-950 font-semibold text-xs disabled:opacity-40"
              >
                {t.sendText}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR / WebDrop Modal */}
      {showQr && localInfo && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-6 max-w-sm w-full text-center space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{t.qrModalTitle}</h3>
              <button onClick={() => setShowQr(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">{t.qrModalDesc}</p>
            <div className="bg-white p-4 rounded-2xl inline-block">
              <QRCodeSVG value={localInfo.qr_url} size={200} />
            </div>
            <div className="bg-stream-card rounded-xl p-3 font-mono text-xs space-y-1">
              <p className="text-stream-cyan break-all">{localInfo.qr_url}</p>
              <p className="text-slate-400">
                PIN: <span className="text-white font-bold tracking-widest">{localInfo.pin}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Incoming Transfer Request Modal */}
      {pendingReq && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-stream-surface border border-stream-cyan/50 rounded-2xl p-6 max-w-md w-full space-y-4 stream-glow">
            <h3 className="font-bold text-lg text-stream-cyan">{t.incomingTitle}</h3>
            <p className="text-sm text-slate-300">
              <span className="font-semibold text-white">{pendingReq.sender_name}</span>{" "}
              {t.incomingDesc} ({pendingReq.files.length} {t.filesCount},{" "}
              {formatBytes(pendingReq.total_size)})
            </p>
            <div className="bg-stream-card rounded-xl p-3 max-h-40 overflow-y-auto space-y-1.5 text-xs">
              {pendingReq.files.map((f) => (
                <div key={f.id} className="flex justify-between gap-2">
                  <span className="truncate text-slate-200">{f.relative_path || f.name}</span>
                  <span className="font-mono text-slate-400 shrink-0">{formatBytes(f.size)}</span>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={trustOnAccept}
                onChange={(e) => setTrustOnAccept(e.target.checked)}
                className="accent-stream-cyan"
              />
              {t.trustDevice}
            </label>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => handleDecision(false)}
                className="py-2.5 rounded-xl bg-stream-rose/15 hover:bg-stream-rose/25 text-stream-rose border border-stream-rose/30 font-semibold text-sm transition"
              >
                {t.reject}
              </button>
              <button
                onClick={() => handleDecision(true)}
                className="py-2.5 rounded-xl bg-stream-emerald hover:bg-stream-emerald/90 text-slate-950 font-semibold text-sm transition"
              >
                {t.accept}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-stream-surface border border-stream-border rounded-2xl p-6 max-w-md w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{t.settingsTitle}</h3>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.deviceName}</label>
                <input
                  value={settingsName}
                  onChange={(e) => setSettingsName(e.target.value)}
                  className="w-full bg-stream-bg border border-stream-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-stream-cyan"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.saveDir}</label>
                <div className="flex gap-2">
                  <input
                    value={settingsSaveDir}
                    onChange={(e) => setSettingsSaveDir(e.target.value)}
                    className="flex-1 bg-stream-bg border border-stream-border rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-stream-cyan"
                  />
                  <button
                    onClick={handleChooseSaveDir}
                    className="px-3 py-2 rounded-xl bg-stream-card hover:bg-stream-border border border-stream-border text-xs"
                  >
                    {t.chooseFolder}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={settingsAutoAccept}
                  onChange={(e) => setSettingsAutoAccept(e.target.checked)}
                  className="accent-stream-cyan"
                />
                {t.autoAccept}
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowSettings(false)}
                className="px-4 py-2 rounded-xl bg-stream-card text-xs"
              >
                {t.close}
              </button>
              <button
                onClick={handleSaveSettings}
                className="px-4 py-2 rounded-xl bg-stream-cyan text-slate-950 font-semibold text-xs"
              >
                {t.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 px-4 py-2.5 rounded-xl text-xs font-medium shadow-xl border z-50 ${
            toast.type === "ok"
              ? "bg-stream-emerald/20 border-stream-emerald/40 text-stream-emerald"
              : "bg-stream-rose/20 border-stream-rose/40 text-stream-rose"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
