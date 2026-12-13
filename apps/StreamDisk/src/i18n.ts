import { ExtensionFilterKey, FileCategory, Lang } from "./types";

export const EXTENSION_PRESETS: Record<
  ExtensionFilterKey,
  { extensions: string[]; badge: string; color: string }
> = {
  all: { extensions: [], badge: "", color: "#38bdf8" },
  video: {
    extensions: ["mp4", "mkv", "avi", "mov", "webm", "wmv"],
    badge: ".mp4 / .mkv",
    color: "#f43f5e",
  },
  archive: {
    extensions: ["zip", "rar", "7z", "tar", "gz"],
    badge: ".zip / .rar / .7z",
    color: "#f59e0b",
  },
  iso: {
    extensions: ["iso", "img", "vhd", "vhdx"],
    badge: ".iso / .img",
    color: "#8b5cf6",
  },
  exec: {
    extensions: ["exe", "msi", "appx", "msix"],
    badge: ".exe / .msi",
    color: "#10b981",
  },
};

export const CATEGORY_COLORS: Record<
  FileCategory,
  { hex: string; bg: string; border: string; badge: string }
> = {
  video: {
    hex: "#f43f5e",
    bg: "from-rose-500/85 to-pink-600/85",
    border: "border-rose-400/40",
    badge: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  },
  games_binaries: {
    hex: "#8b5cf6",
    bg: "from-violet-500/85 to-indigo-600/85",
    border: "border-violet-400/40",
    badge: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  },
  archives: {
    hex: "#f59e0b",
    bg: "from-amber-500/85 to-orange-600/85",
    border: "border-amber-400/40",
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  images: {
    hex: "#10b981",
    bg: "from-emerald-500/85 to-teal-600/85",
    border: "border-emerald-400/40",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  documents: {
    hex: "#0ea5e9",
    bg: "from-sky-500/85 to-blue-600/85",
    border: "border-sky-400/40",
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  },
  audio: {
    hex: "#d946ef",
    bg: "from-fuchsia-500/85 to-purple-600/85",
    border: "border-fuchsia-400/40",
    badge: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
  },
  code_dev: {
    hex: "#06b6d4",
    bg: "from-cyan-500/85 to-sky-600/85",
    border: "border-cyan-400/40",
    badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  },
  other: {
    hex: "#64748b",
    bg: "from-slate-500/80 to-slate-600/80",
    border: "border-slate-400/30",
    badge: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  },
};

export const FOLDER_PALETTE = [
  "#0284c7",
  "#6366f1",
  "#0d9488",
  "#2563eb",
  "#7c3aed",
  "#0891b2",
  "#4f46e5",
  "#059669",
  "#d97706",
  "#db2777",
];

export const translations = {
  tr: {
    appSubtitle: "Ultra Hızlı Disk Analizörü",
    drives: "Sürücüler",
    selectFolder: "Klasör Seç",
    refreshDrives: "Yenile",
    scanDrive: "Tara",
    rescan: "Yeniden Tara",
    used: "Kullanılan",
    free: "Boş",
    total: "Toplam",
    removable: "Çıkarılabilir",
    localDisk: "Yerel Disk",
    customFolderTitle: "Özel Klasör Tara",
    customFolderDesc: "Herhangi bir klasörü seçip alt klasör ve dosya dağılımını anında görselleştirin.",
    chooseFolderBtn: "Klasör Seç ve Tara",
    scanningTitle: "Paralel Disk Taraması Sürüyor...",
    scanningFiles: "Taranan Dosya",
    scanningDirs: "Klasör",
    scanningSize: "Toplam Boyut",
    scanningSkipped: "Atlanan (İzin Yok)",
    elapsed: "Süre",
    cancelScan: "Taramayı İptal Et",
    cancelling: "İptal ediliyor...",
    scanCancelledNotice: "Tarama iptal edildi — kısmi sonuçlar gösteriliyor.",
    tabTreemap: "Ağaç & Treemap",
    tabTopFiles: "En Büyük 100",
    tabTypes: "Tür Dağılımı",
    tabDuplicates: "Kopya Dosyalar",
    tabDiff: "Büyüme (Diff)",
    folderTree: "Klasör Ağacı",
    treemapTitle: "İnteraktif Blok Haritası",
    itemsCount: "öğe",
    files: "dosya",
    folders: "klasör",
    upOneLevel: "Üst Klasör",
    clickToOpen: "İçine girmek için tıkla",
    rightClickActions: "İşlemler için sağ tıkla",
    otherSmallItems: "Diğer küçük öğeler",
    emptyFolder: "Bu klasör boş veya erişilebilir dosya yok.",
    revealInExplorer: "Explorer'da Göster",
    copyPath: "Yolu Kopyala",
    moveToTrash: "Geri Dönüşüm Kutusu'na At",
    protectedTooltip: "Kritik Windows sistem yolu — silme korumalı",
    warnTooltip: "Sistem/Uygulama klasörü — dikkatli silin",
    copiedToast: "Yol panoya kopyalandı",
    trashedToast: "Geri Dönüşüm Kutusu'na taşındı",
    freedLabel: "kazanıldı",
    trashConfirmTitle: "Geri Dönüşüm Kutusu'na Taşı",
    trashConfirmDesc: "Bu öğe Windows Geri Dönüşüm Kutusu'na taşınacak. İstediğiniz zaman geri yükleyebilirsiniz.",
    trashWarnBanner: "Dikkat: Bu öğe Program Files, ProgramData veya AppData altında bulunuyor. Silmek kurulu bir uygulamanın çalışmasını etkileyebilir.",
    cancel: "Vazgeç",
    confirmTrash: "Geri Dönüşüm'e At",
    deleting: "Taşınıyor...",
    searchFilesPlaceholder: "Dosya adı veya yol ara...",
    allCategories: "Tümü",
    rank: "#",
    fileName: "Dosya Adı",
    category: "Kategori",
    size: "Boyut",
    actions: "İşlem",
    noMatchingFiles: "Eşleşen dosya bulunamadı.",
    typeDistTitle: "Dosya Türü Dağılımı",
    typeDistSubtitle: "Taranan tüm dosyaların kategorilere göre alan kullanımı",
    ofTotal: "toplam alan",
    // Forgotten Giant Files
    forgottenToggle: "Unutulan Dev Dosyalar (>500 MB, 6+ Ay)",
    forgottenBanner: "Son 6 aydır erişilmemiş / değiştirilmemiş ve 500 MB'tan büyük dosyalar gösteriliyor",
    forgottenTotal: "Toplam geri kazanılabilir",
    lastTouched: "Son Erişim",
    noForgottenFiles: "Son 6 aydır dokunulmamış 500 MB üzeri dosya bulunamadı.",
    // Extension Filter
    extFilterLabel: "Uzantı:",
    extAll: "Tümü",
    extModeHighlight: "Vurgula",
    extModeFilter: "Sadece Eşleşen",
    extMatchedSummary: "Eşleşen",
    // Duplicate Finder
    dupTitle: "Kopya Dosya Bulucu (SHA-256)",
    dupSubtitle: "Aynı boyuttaki dosyaları önce 64 KB kısmi hash, eşleşirse tam SHA-256 ile doğrular.",
    dupMinSize: "Min. Boyut:",
    dupScanBtn: "Kopyaları Tara",
    dupScanning: "Hash hesaplanıyor...",
    dupGroups: "Kopya Grubu",
    dupExtras: "Fazla Kopya",
    dupReclaimable: "Kazanılabilir Alan",
    dupKeepBadge: "Asıl (Korunacak)",
    dupCopyBadge: "Kopya",
    dupTrashExtrasBtn: "Fazlalıkları Geri Dönüşüm'e At",
    dupNoResults: "Belirtilen boyut üzerinde birebir kopya dosya bulunamadı.",
    dupPromptStart: "Birebir kopya dosyaları bulmak için \"Kopyaları Tara\" butonuna tıklayın.",
    dupBatchTrashed: "fazla kopya Geri Dönüşüm Kutusu'na taşındı",
    // Snapshot Diff
    diffTitle: "Disk Büyüme Karşılaştırması (Snapshot Diff)",
    diffSubtitle: "Mevcut taramayı yerel JSON snapshot olarak kaydedin ve sonraki taramalarla klasör büyümesini karşılaştırın.",
    diffSaveBtn: "Snapshot Kaydet",
    diffSavedToast: "Snapshot kaydedildi",
    diffSelectSnapshot: "Karşılaştırılacak Snapshot:",
    diffNoSnapshots: "Bu dizin için henüz kayıtlı snapshot yok. Önce \"Snapshot Kaydet\" ile bir anlık görüntü oluşturun.",
    diffNetChange: "Net Değişim",
    diffPrevious: "Önceki",
    diffCurrent: "Güncel",
    diffGrownFolders: "Büyüyen Klasör",
    diffShrunkFolders: "Küçülen Klasör",
    diffFolderCol: "Klasör",
    diffDeltaCol: "Değişim",
    diffStatusNew: "Yeni",
    diffStatusGrew: "Büyüdü",
    diffStatusShrunk: "Küçüldü",
    diffStatusRemoved: "Silindi",
    diffNoChanges: "Seçili snapshot ile mevcut tarama arasında klasör boyut farkı yok.",
    diffDeleteSnap: "Snapshot'ı Sil",
    diffDeletedSnapToast: "Snapshot silindi",
    categories: {
      video: "Video",
      games_binaries: "Oyun & İkili",
      archives: "Arşiv",
      images: "Görsel",
      documents: "Belge",
      audio: "Ses",
      code_dev: "Kod & Geliştirme",
      other: "Diğer",
    } as Record<FileCategory, string>,
  },
  en: {
    appSubtitle: "Ultra-Fast Disk Analyzer",
    drives: "Drives",
    selectFolder: "Select Folder",
    refreshDrives: "Refresh",
    scanDrive: "Scan",
    rescan: "Re-scan",
    used: "Used",
    free: "Free",
    total: "Total",
    removable: "Removable",
    localDisk: "Local Disk",
    customFolderTitle: "Scan Custom Folder",
    customFolderDesc: "Pick any folder to instantly visualize subfolder and file space usage.",
    chooseFolderBtn: "Choose Folder & Scan",
    scanningTitle: "Parallel Disk Scan in Progress...",
    scanningFiles: "Files Scanned",
    scanningDirs: "Folders",
    scanningSize: "Total Size",
    scanningSkipped: "Skipped (No Access)",
    elapsed: "Elapsed",
    cancelScan: "Cancel Scan",
    cancelling: "Cancelling...",
    scanCancelledNotice: "Scan cancelled — showing partial results.",
    tabTreemap: "Tree & Treemap",
    tabTopFiles: "Top 100 Files",
    tabTypes: "Type Distribution",
    tabDuplicates: "Duplicates",
    tabDiff: "Growth (Diff)",
    folderTree: "Folder Tree",
    treemapTitle: "Interactive Treemap",
    itemsCount: "items",
    files: "files",
    folders: "folders",
    upOneLevel: "Up One Level",
    clickToOpen: "Click to drill down",
    rightClickActions: "Right-click for actions",
    otherSmallItems: "Other smaller items",
    emptyFolder: "This folder is empty or has no accessible files.",
    revealInExplorer: "Reveal in Explorer",
    copyPath: "Copy Path",
    moveToTrash: "Move to Recycle Bin",
    protectedTooltip: "Critical Windows system path — delete locked",
    warnTooltip: "System/App directory — delete with caution",
    copiedToast: "Path copied to clipboard",
    trashedToast: "Moved to Recycle Bin",
    freedLabel: "freed",
    trashConfirmTitle: "Move to Recycle Bin",
    trashConfirmDesc: "This item will be moved to the Windows Recycle Bin. You can restore it anytime.",
    trashWarnBanner: "Warning: This item is inside Program Files, ProgramData, or AppData. Removing it may affect installed applications.",
    cancel: "Cancel",
    confirmTrash: "Move to Recycle Bin",
    deleting: "Moving...",
    searchFilesPlaceholder: "Search file name or path...",
    allCategories: "All",
    rank: "#",
    fileName: "File Name",
    category: "Category",
    size: "Size",
    actions: "Actions",
    noMatchingFiles: "No matching files found.",
    typeDistTitle: "File Type Distribution",
    typeDistSubtitle: "Storage usage breakdown by category across all scanned files",
    ofTotal: "of total",
    // Forgotten Giant Files
    forgottenToggle: "Forgotten Giant Files (>500 MB, 6+ Mo)",
    forgottenBanner: "Showing files larger than 500 MB not accessed or modified in the last 6 months",
    forgottenTotal: "Total reclaimable",
    lastTouched: "Last Touched",
    noForgottenFiles: "No files larger than 500 MB untouched for 6+ months were found.",
    // Extension Filter
    extFilterLabel: "Extension:",
    extAll: "All",
    extModeHighlight: "Highlight",
    extModeFilter: "Matches Only",
    extMatchedSummary: "Matched",
    // Duplicate Finder
    dupTitle: "Duplicate File Finder (SHA-256)",
    dupSubtitle: "Matches equal-size files via fast 64 KB head/tail hash, then verifies with full SHA-256.",
    dupMinSize: "Min Size:",
    dupScanBtn: "Scan Duplicates",
    dupScanning: "Computing hashes...",
    dupGroups: "Duplicate Groups",
    dupExtras: "Extra Copies",
    dupReclaimable: "Reclaimable Space",
    dupKeepBadge: "Original (Keep)",
    dupCopyBadge: "Duplicate",
    dupTrashExtrasBtn: "Trash Extras",
    dupNoResults: "No exact duplicate files found above the selected size.",
    dupPromptStart: "Click \"Scan Duplicates\" to find exact duplicate files in this scan.",
    dupBatchTrashed: "duplicate files moved to Recycle Bin",
    // Snapshot Diff
    diffTitle: "Disk Growth Comparison (Snapshot Diff)",
    diffSubtitle: "Save the current scan as a local JSON snapshot and compare folder growth against future scans.",
    diffSaveBtn: "Save Snapshot",
    diffSavedToast: "Snapshot saved",
    diffSelectSnapshot: "Compare With Snapshot:",
    diffNoSnapshots: "No saved snapshots for this path yet. Click \"Save Snapshot\" first to record a baseline.",
    diffNetChange: "Net Change",
    diffPrevious: "Previous",
    diffCurrent: "Current",
    diffGrownFolders: "Grown Folders",
    diffShrunkFolders: "Shrunk Folders",
    diffFolderCol: "Folder",
    diffDeltaCol: "Delta",
    diffStatusNew: "New",
    diffStatusGrew: "Grew",
    diffStatusShrunk: "Shrunk",
    diffStatusRemoved: "Removed",
    diffNoChanges: "No folder size differences between the selected snapshot and current scan.",
    diffDeleteSnap: "Delete Snapshot",
    diffDeletedSnapToast: "Snapshot deleted",
    categories: {
      video: "Video",
      games_binaries: "Games & Binaries",
      archives: "Archives",
      images: "Images",
      documents: "Documents",
      audio: "Audio",
      code_dev: "Code & Dev",
      other: "Other",
    } as Record<FileCategory, string>,
  },
};

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes === 0) return "0 B";
  const sign = bytes < 0 ? "-" : "";
  const abs = Math.abs(bytes);
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(abs) / Math.log(k)), sizes.length - 1);
  const val = abs / Math.pow(k, i);
  const d = i === 0 ? 0 : val >= 100 ? 1 : decimals;
  return `${sign}${val.toFixed(d)} ${sizes[i]}`;
}

export function formatSignedBytes(delta: number): string {
  if (delta > 0) return `+${formatBytes(delta)}`;
  if (delta < 0) return formatBytes(delta);
  return "0 B";
}

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-US").format(n);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)} s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}m ${rem}s`;
}

export function formatEpochDate(epochSec: number, lang: Lang): string {
  if (!epochSec) return "—";
  return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(new Date(epochSec * 1000));
}

export function formatEpochDateTime(epochSec: number, lang: Lang): string {
  if (!epochSec) return "—";
  return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(epochSec * 1000));
}
