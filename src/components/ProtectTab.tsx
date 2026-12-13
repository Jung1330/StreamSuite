import { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
} from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  getPdfInfo,
  isPdfPath,
  pickPdfFiles,
  pickSavePdfPath,
  protectPdf,
  stripExtension,
  unlockPdf,
} from "../lib/tauri";
import { OperationResult, PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface ProtectTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

export function ProtectTab({
  t,
  isDragging,
  registerDropHandler,
}: ProtectTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [mode, setMode] = useState<"protect" | "unlock">("protect");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const loadFile = async (paths: string[]) => {
    setError(null);
    const first = paths.find(isPdfPath);
    if (!first) {
      setError(t.common.onlyPdfAllowed);
      return;
    }
    try {
      const info = await getPdfInfo(first);
      setFile(info);
      // Automatically switch to the matching mode based on encryption status
      setMode(info.isEncrypted ? "unlock" : "protect");
      setPassword("");
      setConfirmPassword("");
      setResult(null);
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    registerDropHandler((paths) => {
      void loadFile(paths);
    });
  });

  const handleBrowse = async () => {
    const picked = await pickPdfFiles(false);
    if (picked.length > 0) {
      await loadFile(picked);
    }
  };

  const handleSubmit = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    if (!password) {
      setError(t.protect.passwordEmpty);
      return;
    }

    if (mode === "protect") {
      if (file.isEncrypted) {
        setError(t.protect.alreadyEncrypted);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.protect.passwordMismatch);
        return;
      }
      const defaultName = `${stripExtension(file.name)}_protected.pdf`;
      const outPath = await pickSavePdfPath(defaultName);
      if (!outPath) return;

      setBusy(true);
      try {
        const res = await protectPdf(file.path, password, null, outPath);
        setResult(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
    } else {
      if (!file.isEncrypted) {
        setError(t.protect.notEncrypted);
        return;
      }
      const defaultName = `${stripExtension(file.name)}_unlocked.pdf`;
      const outPath = await pickSavePdfPath(defaultName);
      if (!outPath) return;

      setBusy(true);
      try {
        const res = await unlockPdf(file.path, password, outPath);
        setResult(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
    }
  };

  return (
    <div className="space-y-5">
      {!file ? (
        <DropZone
          title={t.common.dropPdfSingle}
          subtitle={t.common.orClickBrowse}
          releaseLabel={t.common.releaseToDrop}
          isDragging={isDragging}
          onClick={handleBrowse}
        />
      ) : (
        <>
          {/* File Card */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  file.isEncrypted
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-rose-500/15 text-rose-400"
                }`}
              >
                {file.isEncrypted ? (
                  <Lock className="w-5 h-5" />
                ) : (
                  <FileText className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-white truncate" title={file.path}>
                    {file.name}
                  </p>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      file.isEncrypted
                        ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                        : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    }`}
                  >
                    {file.isEncrypted
                      ? t.protect.encryptedBadge
                      : t.protect.unlockedBadge}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {file.pageCount > 0 ? `${file.pageCount} ${t.common.pages} • ` : ""}
                  {formatBytes(file.sizeBytes)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleBrowse}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-200 transition-colors shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t.common.changeFile}
            </button>
          </div>

          {/* Mode + Password Panel */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-5 space-y-4">
            <div className="grid grid-cols-2 gap-2 bg-surface-950 p-1.5 rounded-xl border border-surface-700/60">
              <button
                type="button"
                onClick={() => {
                  setMode("protect");
                  setError(null);
                  setResult(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
                  mode === "protect"
                    ? "bg-rose-500 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {t.protect.modeProtect}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("unlock");
                  setError(null);
                  setResult(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
                  mode === "unlock"
                    ? "bg-rose-500 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <LockOpen className="w-3.5 h-3.5" />
                {t.protect.modeUnlock}
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {mode === "protect"
                    ? t.protect.passwordLabel
                    : t.protect.currentPasswordLabel}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === "protect"
                        ? t.protect.passwordPlaceholder
                        : t.protect.currentPasswordPlaceholder
                    }
                    className="w-full rounded-xl bg-surface-950 border border-surface-700 pl-10 pr-10 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {mode === "protect" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t.protect.confirmLabel}
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t.protect.confirmPlaceholder}
                    className="w-full rounded-xl bg-surface-950 border border-surface-700 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500 transition-colors"
                  />
                </div>
              )}

              <p className="text-xs text-slate-400">
                {mode === "protect" ? t.protect.protectHint : t.protect.unlockHint}
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || !password}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mode === "protect" ? (
                <Lock className="w-4 h-4" />
              ) : (
                <LockOpen className="w-4 h-4" />
              )}
              {busy
                ? t.common.processing
                : mode === "protect"
                ? t.protect.protectAction
                : t.protect.unlockAction}
            </button>
          </div>
        </>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          <span className="font-semibold">{t.common.errorPrefix}</span> {error}
        </div>
      )}

      {result && (
        <ResultBanner
          outputPath={result.outputPath}
          sizeBytes={result.sizeBytes}
          subtitle={`${result.pageCount} ${t.common.pages}`}
          t={t}
        />
      )}
    </div>
  );
}
