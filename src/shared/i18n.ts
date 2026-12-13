import type { Language, PauseReason, WallpaperItem, WallpaperKind } from "./types";

export interface Dictionary {
  appTagline: string;
  navLibrary: string;
  navMonitors: string;
  navPerformance: string;
  addWallpaper: string;
  dropOverlayTitle: string;
  dropOverlaySubtitle: string;
  searchPlaceholder: string;
  filterAll: string;
  filterFavorites: string;
  filterBuiltin: string;
  filterVideo: string;
  filterImage: string;
  filterHtml: string;
  targetMonitor: string;
  allMonitors: string;
  monitorLabel: (index: number) => string;
  primaryBadge: string;
  refreshMonitors: string;
  apply: string;
  active: string;
  stop: string;
  stopAll: string;
  pause: string;
  resume: string;
  favoriteAdd: string;
  favoriteRemove: string;
  deleteWallpaper: string;
  noWallpapersTitle: string;
  noWallpapersDesc: string;
  engineStatusTitle: string;
  statusIdle: string;
  statusRunning: string;
  statusPausedManual: string;
  statusPausedFullscreen: string;
  statusPausedMaximized: string;
  statusPausedBattery: string;
  zeroGpuBadge: string;
  playbackControls: string;
  speedLabel: string;
  volumeLabel: string;
  mutedLabel: string;
  fitModeLabel: string;
  fitCover: string;
  fitContain: string;
  fitFill: string;
  perfTitle: string;
  perfSubtitle: string;
  pauseFullscreenTitle: string;
  pauseFullscreenDesc: string;
  pauseMaximizedTitle: string;
  pauseMaximizedDesc: string;
  pauseBatteryTitle: string;
  pauseBatteryDesc: string;
  traySectionTitle: string;
  minimizeToTrayTitle: string;
  minimizeToTrayDesc: string;
  telemetryTitle: string;
  telemetryDesktopLayer: string;
  telemetryPowerSource: string;
  telemetryFullscreen: string;
  telemetryActiveDisplays: string;
  powerBattery: string;
  powerAc: string;
  detectedYes: string;
  detectedNo: string;
  monitorsTitle: string;
  monitorsSubtitle: string;
  assignedWallpaper: string;
  noneAssigned: string;
  stopMonitor: string;
  kindVideo: string;
  kindImage: string;
  kindHtml: string;
  kindBuiltin: string;
  builtinAuroraName: string;
  builtinAuroraDesc: string;
  builtinStarfieldName: string;
  builtinStarfieldDesc: string;
  builtinClockName: string;
  builtinClockDesc: string;
  toastImported: (count: number) => string;
  toastApplied: (name: string) => string;
  toastStopped: string;
  toastDeleted: string;
  toastError: (msg: string) => string;
  dialogTitle: string;
  dialogFilterAll: string;
  dialogFilterVideo: string;
  dialogFilterImage: string;
  dialogFilterHtml: string;
  desktopModeRaised: string;
  desktopModeClassic: string;
  desktopModeFallback: string;
  desktopModeIdle: string;
  quitApp: string;
}

const TR: Dictionary = {
  appTagline: "Canlı Duvar Kağıdı Motoru",
  navLibrary: "Kütüphane",
  navMonitors: "Monitörler",
  navPerformance: "Performans & Ayarlar",
  addWallpaper: "Duvar Kağıdı Ekle",
  dropOverlayTitle: "Dosyaları Buraya Bırakın",
  dropOverlaySubtitle: "MP4, WebM, MKV, GIF, WebP, PNG, JPG veya yerel HTML desteklenir",
  searchPlaceholder: "Duvar kağıdı ara...",
  filterAll: "Tümü",
  filterFavorites: "Favoriler",
  filterBuiltin: "Şablonlar",
  filterVideo: "Video",
  filterImage: "Görsel / GIF",
  filterHtml: "HTML",
  targetMonitor: "Hedef Monitör",
  allMonitors: "Tüm Monitörler",
  monitorLabel: (i) => `Monitör ${i + 1}`,
  primaryBadge: "Ana",
  refreshMonitors: "Monitörleri Yenile",
  apply: "Uygula",
  active: "Aktif",
  stop: "Durdur",
  stopAll: "Duvar Kağıdını Kapat",
  pause: "Duraklat",
  resume: "Devam Et",
  favoriteAdd: "Favorilere Ekle",
  favoriteRemove: "Favorilerden Çıkar",
  deleteWallpaper: "Kütüphaneden Sil",
  noWallpapersTitle: "Eşleşen duvar kağıdı yok",
  noWallpapersDesc: "Yeni video, GIF, görsel veya HTML eklemek için sürükleyip bırakın.",
  engineStatusTitle: "Motor Durumu",
  statusIdle: "Hazır",
  statusRunning: "Çalışıyor",
  statusPausedManual: "Duraklatıldı (Manuel)",
  statusPausedFullscreen: "Duraklatıldı (Tam Ekran)",
  statusPausedMaximized: "Duraklatıldı (Büyütülmüş)",
  statusPausedBattery: "Duraklatıldı (Pil Modu)",
  zeroGpuBadge: "%0 CPU/GPU",
  playbackControls: "Oynatma Ayarları",
  speedLabel: "Hız",
  volumeLabel: "Ses",
  mutedLabel: "Sessiz",
  fitModeLabel: "Sığdırma",
  fitCover: "Kapla (Cover)",
  fitContain: "Sığdır (Contain)",
  fitFill: "Uzat (Fill)",
  perfTitle: "Akıllı Performans & Otomatik Duraklatma",
  perfSubtitle: "Oyun, tam ekran video veya pil kullanımında CPU/GPU tüketimini anında %0'a indirir.",
  pauseFullscreenTitle: "Tam Ekran Oyun / Video Algılama",
  pauseFullscreenDesc: "Ön planda monitörü tam kaplayan bir uygulama veya oyun varken otomatik duraklatır.",
  pauseMaximizedTitle: "Büyütülmüş (Maximized) Pencere Koruması",
  pauseMaximizedDesc: "Herhangi bir uygulama penceresi tam ekran veya büyütülmüş durumdayken duraklatır.",
  pauseBatteryTitle: "Laptop Pil Koruması",
  pauseBatteryDesc: "Bilgisayar pil moduna geçtiğinde duvar kağıdını otomatik duraklatır.",
  traySectionTitle: "Sistem Tepsisi & Davranış",
  minimizeToTrayTitle: "Kapatınca Sistem Tepsisine Küçült",
  minimizeToTrayDesc: "Kontrol paneli kapatıldığında arka planda sessiz çalışmaya devam eder.",
  telemetryTitle: "Canlı Motor Bilgisi",
  telemetryDesktopLayer: "Masaüstü Katmanı",
  telemetryPowerSource: "Güç Kaynağı",
  telemetryFullscreen: "Tam Ekran Algılandı",
  telemetryActiveDisplays: "Aktif Monitör",
  powerBattery: "Pil Modu",
  powerAc: "Fişe Takılı (AC)",
  detectedYes: "Evet",
  detectedNo: "Hayır",
  monitorsTitle: "Çoklu Monitör Yönetimi",
  monitorsSubtitle: "Her monitöre bağımsız canlı duvar kağıdı atayın veya hepsine tek tıkla uygulayın.",
  assignedWallpaper: "Atanan Duvar Kağıdı",
  noneAssigned: "Aktif duvar kağıdı yok",
  stopMonitor: "Bu Monitörü Kapat",
  kindVideo: "Video",
  kindImage: "Görsel / GIF",
  kindHtml: "HTML",
  kindBuiltin: "Canlı Şablon",
  builtinAuroraName: "Aurora Akışı",
  builtinAuroraDesc: "Akıcı kuzey ışıkları dalgaları — hafif Canvas motoru",
  builtinStarfieldName: "Yıldız Alanı",
  builtinStarfieldDesc: "3B derinlikli uzay ve nebula parçacık akışı",
  builtinClockName: "Minimal Dijital Saat",
  builtinClockDesc: "Windows 11 Fluent tipografi ve nefes alan arka plan",
  toastImported: (n) => `${n} duvar kağıdı kütüphaneye eklendi`,
  toastApplied: (name) => `"${name}" masaüstüne uygulandı`,
  toastStopped: "Duvar kağıdı kapatıldı ve masaüstü yenilendi",
  toastDeleted: "Duvar kağıdı kütüphaneden kaldırıldı",
  toastError: (msg) => `Hata: ${msg}`,
  dialogTitle: "Duvar Kağıdı Seç",
  dialogFilterAll: "Desteklenen Tüm Dosyalar",
  dialogFilterVideo: "Video Dosyaları",
  dialogFilterImage: "GIF ve Görseller",
  dialogFilterHtml: "HTML Duvar Kağıtları",
  desktopModeRaised: "Win11 24H2+ (Progman Layered)",
  desktopModeClassic: "Klasik WorkerW",
  desktopModeFallback: "Progman Uyumluluk",
  desktopModeIdle: "Beklemede",
  quitApp: "Tamamen Çık",
};

const EN: Dictionary = {
  appTagline: "Live Wallpaper Engine",
  navLibrary: "Library",
  navMonitors: "Monitors",
  navPerformance: "Performance & Settings",
  addWallpaper: "Add Wallpaper",
  dropOverlayTitle: "Drop Files to Import",
  dropOverlaySubtitle: "Supports MP4, WebM, MKV, GIF, WebP, PNG, JPG, or local HTML",
  searchPlaceholder: "Search wallpapers...",
  filterAll: "All",
  filterFavorites: "Favorites",
  filterBuiltin: "Templates",
  filterVideo: "Video",
  filterImage: "Image / GIF",
  filterHtml: "HTML",
  targetMonitor: "Target Display",
  allMonitors: "All Monitors",
  monitorLabel: (i) => `Monitor ${i + 1}`,
  primaryBadge: "Primary",
  refreshMonitors: "Refresh Monitors",
  apply: "Apply",
  active: "Active",
  stop: "Stop",
  stopAll: "Stop Wallpaper",
  pause: "Pause",
  resume: "Resume",
  favoriteAdd: "Add to Favorites",
  favoriteRemove: "Remove Favorite",
  deleteWallpaper: "Remove from Library",
  noWallpapersTitle: "No matching wallpapers",
  noWallpapersDesc: "Drag and drop videos, GIFs, images, or HTML files to get started.",
  engineStatusTitle: "Engine Status",
  statusIdle: "Idle",
  statusRunning: "Running",
  statusPausedManual: "Paused (Manual)",
  statusPausedFullscreen: "Paused (Fullscreen)",
  statusPausedMaximized: "Paused (Maximized)",
  statusPausedBattery: "Paused (Battery)",
  zeroGpuBadge: "0% CPU/GPU",
  playbackControls: "Playback Controls",
  speedLabel: "Speed",
  volumeLabel: "Volume",
  mutedLabel: "Muted",
  fitModeLabel: "Scale",
  fitCover: "Cover",
  fitContain: "Contain",
  fitFill: "Fill",
  perfTitle: "Smart Performance & Auto-Pause",
  perfSubtitle: "Drops wallpaper CPU/GPU load to 0% during games, fullscreen video, or battery power.",
  pauseFullscreenTitle: "Fullscreen Game / Video Detection",
  pauseFullscreenDesc: "Automatically pauses playback whenever a foreground app covers the display.",
  pauseMaximizedTitle: "Pause on Maximized Windows",
  pauseMaximizedDesc: "Pauses live wallpapers when any application window is maximized or fullscreen.",
  pauseBatteryTitle: "Laptop Battery Protection",
  pauseBatteryDesc: "Automatically pauses wallpaper rendering while running on battery power.",
  traySectionTitle: "System Tray & Behavior",
  minimizeToTrayTitle: "Minimize to System Tray on Close",
  minimizeToTrayDesc: "Keep StreamWall running silently in the tray when the control panel is closed.",
  telemetryTitle: "Live Engine Telemetry",
  telemetryDesktopLayer: "Desktop Layer",
  telemetryPowerSource: "Power Source",
  telemetryFullscreen: "Fullscreen Detected",
  telemetryActiveDisplays: "Active Displays",
  powerBattery: "On Battery",
  powerAc: "Plugged In (AC)",
  detectedYes: "Yes",
  detectedNo: "No",
  monitorsTitle: "Multi-Monitor Control",
  monitorsSubtitle: "Assign an independent live wallpaper per display or apply one across all screens.",
  assignedWallpaper: "Assigned Wallpaper",
  noneAssigned: "No active wallpaper",
  stopMonitor: "Stop Display",
  kindVideo: "Video",
  kindImage: "Image / GIF",
  kindHtml: "HTML",
  kindBuiltin: "Live Template",
  builtinAuroraName: "Aurora Flow",
  builtinAuroraDesc: "Silky northern lights ribbons powered by lightweight Canvas",
  builtinStarfieldName: "Starfield",
  builtinStarfieldDesc: "3D depth parallax starfield with soft nebula atmosphere",
  builtinClockName: "Minimal Digital Clock",
  builtinClockDesc: "Windows 11 Fluent typography over a breathing ambient mesh",
  toastImported: (n) => `Added ${n} wallpaper${n === 1 ? "" : "s"} to library`,
  toastApplied: (name) => `Applied "${name}" to desktop`,
  toastStopped: "Wallpaper stopped and desktop refreshed",
  toastDeleted: "Wallpaper removed from library",
  toastError: (msg) => `Error: ${msg}`,
  dialogTitle: "Select Wallpapers",
  dialogFilterAll: "All Supported Wallpapers",
  dialogFilterVideo: "Video Files",
  dialogFilterImage: "GIF & Images",
  dialogFilterHtml: "HTML Wallpapers",
  desktopModeRaised: "Win11 24H2+ (Progman Layered)",
  desktopModeClassic: "Classic WorkerW",
  desktopModeFallback: "Progman Compatibility",
  desktopModeIdle: "Standby",
  quitApp: "Quit Completely",
};

export function getDict(lang: Language): Dictionary {
  return lang === "en" ? EN : TR;
}

export function getWallpaperDisplayName(item: WallpaperItem, lang: Language): string {
  const d = getDict(lang);
  if (item.builtin) {
    if (item.source === "aurora") return d.builtinAuroraName;
    if (item.source === "starfield") return d.builtinStarfieldName;
    if (item.source === "clock") return d.builtinClockName;
  }
  return item.name;
}

export function getWallpaperSubtitle(item: WallpaperItem, lang: Language): string {
  const d = getDict(lang);
  if (item.builtin) {
    if (item.source === "aurora") return d.builtinAuroraDesc;
    if (item.source === "starfield") return d.builtinStarfieldDesc;
    if (item.source === "clock") return d.builtinClockDesc;
  }
  return item.extension ? item.extension.toUpperCase() : kindLabel(item.kind, lang);
}

export function kindLabel(kind: WallpaperKind, lang: Language): string {
  const d = getDict(lang);
  switch (kind) {
    case "video":
      return d.kindVideo;
    case "image":
      return d.kindImage;
    case "html":
      return d.kindHtml;
    case "builtin":
      return d.kindBuiltin;
  }
}

export function pauseReasonLabel(isRunning: boolean, reason: PauseReason, lang: Language): string {
  const d = getDict(lang);
  if (!isRunning) return d.statusIdle;
  switch (reason) {
    case "none":
      return d.statusRunning;
    case "manual":
      return d.statusPausedManual;
    case "fullscreen":
      return d.statusPausedFullscreen;
    case "maximized":
      return d.statusPausedMaximized;
    case "battery":
      return d.statusPausedBattery;
  }
}

export function desktopModeLabel(mode: string, lang: Language): string {
  const d = getDict(lang);
  switch (mode) {
    case "win11-24h2-progman":
      return d.desktopModeRaised;
    case "classic-workerw":
      return d.desktopModeClassic;
    case "fallback-progman":
      return d.desktopModeFallback;
    default:
      return d.desktopModeIdle;
  }
}
