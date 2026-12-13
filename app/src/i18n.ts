import type { Lang } from "./types";

export interface Dictionary {
  appSubtitle: string;
  deviceSelectorLabel: string;
  noDevices: string;
  defaultBadge: string;
  savedProfileBadge: string;
  refreshDevices: string;
  perDeviceProfiles: string;
  perDeviceHint: string;

  apoMissingTitle: string;
  apoMissingDesc: string;
  apoGuideBtn: string;
  apoRecheckBtn: string;
  apoConnected: string;
  apoNotInstalled: string;
  apoWriteError: string;
  apoPreviewBtn: string;

  masterBoostTitle: string;
  masterBoostSub: string;
  bypassBtnActive: string;
  bypassBtnBypassed: string;
  bypassHint: string;
  normalLabel: string;
  maxBoostLabel: string;
  statusActive: string;
  statusBypassed: string;

  peakMeterTitle: string;
  clipWarning: string;
  cleanSignal: string;
  clippingGuardLabel: string;
  clippingGuardSub: string;
  safeCeilingLabel: string;
  guardTrimming: string;
  windowsVolLabel: string;
  mutedLabel: string;

  toneSectionTitle: string;
  bassBoostLabel: string;
  bassBoostSub: string;
  voiceClarityLabel: string;
  voiceClaritySub: string;

  presetsTitle: string;
  savePresetBtn: string;
  customBadge: string;
  presetNames: Record<string, string>;

  eqTitle: string;
  eqHint: string;
  resetEqBtn: string;
  freqResponseTitle: string;

  trayHint: string;
  extensionBtn: string;

  apoModalTitle: string;
  apoModalIntro: string;
  apoStep1: string;
  apoStep2: string;
  apoStep3: string;
  apoStep4: string;
  apoDownloadBtn: string;
  apoPathLabel: string;

  saveModalTitle: string;
  saveModalPlaceholder: string;
  saveModalConfirm: string;
  cancelBtn: string;

  previewModalTitle: string;
  previewModalSub: string;

  extModalTitle: string;
  extModalIntro: string;
  extFeat1: string;
  extFeat2: string;
  extFeat3: string;
  extInstallNote: string;
  closeBtn: string;
}

export const dictionaries: Record<Lang, Dictionary> = {
  tr: {
    appSubtitle: "Sistem Geneli Ses Güçlendirici",
    deviceSelectorLabel: "Çıkış Cihazı",
    noDevices: "Aktif ses cihazı bulunamadı",
    defaultBadge: "Varsayılan",
    savedProfileBadge: "Kayıtlı Profil",
    refreshDevices: "Cihazları Yenile",
    perDeviceProfiles: "Cihaz Bazlı Profil",
    perDeviceHint: "Kulaklık ve hoparlör için ayrı boost/EQ hatırla",

    apoMissingTitle: "Sistem geneli boost için ücretsiz açık kaynak Equalizer APO gerekir",
    apoMissingDesc:
      "Tarayıcı uzantısı ve canlı WASAPI seviye göstergesi şu an da çalışır. Sistem geneli %500 boost için Equalizer APO kurun.",
    apoGuideBtn: "Kurulum Rehberi & İndir",
    apoRecheckBtn: "Tekrar Kontrol Et",
    apoConnected: "Equalizer APO Bağlı",
    apoNotInstalled: "Equalizer APO Kurulu Değil",
    apoWriteError: "APO Yazma Hatası",
    apoPreviewBtn: "streamamp.txt",

    masterBoostTitle: "Ana Ses Yükseltme",
    masterBoostSub: "Sistem geneli gerçek zamanlı preamp (+24 dB)",
    bypassBtnActive: "Bypass (%100 Normal)",
    bypassBtnBypassed: "Boost'u Yeniden Aç",
    bypassHint: "Global Kısayol",
    normalLabel: "Normal",
    maxBoostLabel: "Maksimum",
    statusActive: "AKTİF",
    statusBypassed: "BYPASS",

    peakMeterTitle: "Canlı WASAPI Seviye & Koruma",
    clipWarning: "CIZIRTI / PİK!",
    cleanSignal: "Temiz Sinyal",
    clippingGuardLabel: "Cızırtı Koruması (Güvenli Tavan)",
    clippingGuardSub: "Yüksek dB'de toplam kazancı tavan içinde tutar",
    safeCeilingLabel: "Tavan",
    guardTrimming: "Koruma aktif",
    windowsVolLabel: "Windows Ses",
    mutedLabel: "Sessiz",

    toneSectionTitle: "Bas & Ses Netliği",
    bassBoostLabel: "Bass Boost",
    bassBoostSub: "80 Hz Low-Shelf alt frekans güçlendirme",
    voiceClarityLabel: "Ses Netleştirme",
    voiceClaritySub: "Diyalog ve Discord için 2–4 kHz vurgu",

    presetsTitle: "Ses Profilleri",
    savePresetBtn: "Profil Kaydet",
    customBadge: "Özel",
    presetNames: {
      flat: "Düz (Flat)",
      fps_gaming: "FPS Oyun (Ayak Sesi)",
      cinema: "Sinema / Dizi",
      deep_bass: "Derin Bass",
      night_mode: "Gece Modu",
      music: "Müzik",
    },

    eqTitle: "10-Band Grafik Ekolayzer",
    eqHint: "Sıfırlamak için banda çift tıklayın",
    resetEqBtn: "EQ Sıfırla",
    freqResponseTitle: "Canlı Frekans Tepkisi (20 Hz – 20 kHz)",

    trayHint: "Kapatıldığında sistem tepsisinde sessiz çalışır",
    extensionBtn: "Tarayıcı Uzantısı (%600)",

    apoModalTitle: "Equalizer APO Kurulum Rehberi",
    apoModalIntro:
      "Windows'ta sürücü imzası gerektirmeden %100 → %500 sistem geneli ses yükseltme için ücretsiz açık kaynak Equalizer APO motoru kullanılır.",
    apoStep1: "Aşağıdaki butonla resmi SourceForge sayfasından Equalizer APO kurulum dosyasını indirin.",
    apoStep2: "Kurulum sırasında açılan Configurator penceresinde kullandığınız hoparlör ve kulaklık çıkışlarını işaretleyin.",
    apoStep3: "İstenirse bilgisayarı veya Windows Ses hizmetini yeniden başlatın.",
    apoStep4: "StreamAmp'e dönüp 'Tekrar Kontrol Et' butonuna basın — Include: streamamp.txt otomatik olarak güvenle bağlanır.",
    apoDownloadBtn: "Equalizer APO İndir (SourceForge)",
    apoPathLabel: "Beklenen konum",

    saveModalTitle: "Özel Profil Kaydet",
    saveModalPlaceholder: "Örn. Valorant Kulaklık, Gece Netflix...",
    saveModalConfirm: "Profili Kaydet",
    cancelBtn: "İptal",

    previewModalTitle: "Canlı Equalizer APO Çıktısı (streamamp.txt)",
    previewModalSub: "Bu kurallar her değişiklikte <10ms içinde Equalizer APO'ya uygulanır.",

    extModalTitle: "StreamAmp Tarayıcı Uzantısı (Chrome / Edge / Firefox)",
    extModalIntro:
      "Equalizer APO kurmadan dahi herhangi bir tarayıcı sekmesindeki video, dizi, YouTube, Twitch veya Kick sesini anında yükseltebilirsiniz.",
    extFeat1: "Web Audio API GainNode ile sekme bazlı %100 → %600 ses yükseltme",
    extFeat2: "DynamicsCompressorNode Soft Limiter ile cızırtı ve patlama önleme",
    extFeat3: "Tek tık 80 Hz Bass Boost, Mono modu ve araç çubuğunda canlı % rozeti",
    extInstallNote:
      "Kurulum: Chrome/Edge'de chrome://extensions → Geliştirici Modu → 'Paketlenmemiş öğe yükle' ile extension/ klasörünü seçin. Firefox'ta about:debugging üzerinden yükleyebilirsiniz.",
    closeBtn: "Kapat",
  },

  en: {
    appSubtitle: "System-Wide Sound Booster",
    deviceSelectorLabel: "Output Device",
    noDevices: "No active audio devices found",
    defaultBadge: "Default",
    savedProfileBadge: "Saved Profile",
    refreshDevices: "Refresh Devices",
    perDeviceProfiles: "Per-Device Profile",
    perDeviceHint: "Remember separate boost & EQ for headphones vs speakers",

    apoMissingTitle: "Free open-source Equalizer APO is required for system-wide boost",
    apoMissingDesc:
      "The browser extension and live WASAPI peak meter still work right now. Install Equalizer APO to enable 500% system-wide boost.",
    apoGuideBtn: "Setup Guide & Download",
    apoRecheckBtn: "Recheck",
    apoConnected: "Equalizer APO Connected",
    apoNotInstalled: "Equalizer APO Not Installed",
    apoWriteError: "APO Write Error",
    apoPreviewBtn: "streamamp.txt",

    masterBoostTitle: "Master Volume Boost",
    masterBoostSub: "Real-time system-wide preamp up to +24 dB",
    bypassBtnActive: "Bypass (100% Normal)",
    bypassBtnBypassed: "Re-enable Boost",
    bypassHint: "Global Shortcut",
    normalLabel: "Normal",
    maxBoostLabel: "Maximum",
    statusActive: "ACTIVE",
    statusBypassed: "BYPASSED",

    peakMeterTitle: "Live WASAPI Peak & Clipping Guard",
    clipWarning: "CLIPPING PEAK!",
    cleanSignal: "Clean Signal",
    clippingGuardLabel: "Clipping Guard (Safe Ceiling)",
    clippingGuardSub: "Caps combined preamp + EQ headroom to reduce distortion",
    safeCeilingLabel: "Ceiling",
    guardTrimming: "Guard active",
    windowsVolLabel: "Windows Vol",
    mutedLabel: "Muted",

    toneSectionTitle: "Bass & Voice Clarity",
    bassBoostLabel: "Bass Boost",
    bassBoostSub: "80 Hz Low-Shelf sub-bass enhancement",
    voiceClarityLabel: "Voice Clarity",
    voiceClaritySub: "2–4 kHz presence boost for dialogue & Discord",

    presetsTitle: "Audio Profiles",
    savePresetBtn: "Save Profile",
    customBadge: "Custom",
    presetNames: {
      flat: "Flat",
      fps_gaming: "FPS Gaming (Footsteps)",
      cinema: "Cinema / Series",
      deep_bass: "Deep Bass",
      night_mode: "Night Mode",
      music: "Music",
    },

    eqTitle: "10-Band Graphic Equalizer",
    eqHint: "Double-click any band to reset to 0 dB",
    resetEqBtn: "Reset EQ",
    freqResponseTitle: "Live Frequency Response (20 Hz – 20 kHz)",

    trayHint: "Runs silently in system tray when closed",
    extensionBtn: "Browser Extension (600%)",

    apoModalTitle: "Equalizer APO Setup Guide",
    apoModalIntro:
      "StreamAmp uses the free, open-source Equalizer APO engine to deliver true 100% → 500% system-wide audio amplification on Windows without unsigned drivers.",
    apoStep1: "Download the official Equalizer APO installer from SourceForge using the button below.",
    apoStep2: "During setup, check your speakers and headphones inside the Configurator window.",
    apoStep3: "Reboot your PC or restart Windows Audio Service if prompted.",
    apoStep4: "Return to StreamAmp and click 'Recheck' — Include: streamamp.txt will be safely added without touching existing rules.",
    apoDownloadBtn: "Download Equalizer APO (SourceForge)",
    apoPathLabel: "Expected path",

    saveModalTitle: "Save Custom Profile",
    saveModalPlaceholder: "e.g. Valorant Headset, Late Night Movies...",
    saveModalConfirm: "Save Profile",
    cancelBtn: "Cancel",

    previewModalTitle: "Live Equalizer APO Rules (streamamp.txt)",
    previewModalSub: "Applied to Equalizer APO in <10ms on every change.",

    extModalTitle: "StreamAmp Browser Extension (Chrome / Edge / Firefox)",
    extModalIntro:
      "Boost any browser tab's audio instantly — even without Equalizer APO — across YouTube, Netflix, Twitch, Kick, and web streams.",
    extFeat1: "100% → 600% per-tab amplification via Web Audio API GainNode",
    extFeat2: "Built-in DynamicsCompressorNode Soft Limiter to prevent harsh clipping",
    extFeat3: "One-click 80 Hz Bass Boost, Mono toggle, and live % toolbar badge",
    extInstallNote:
      "Install: Open chrome://extensions (or edge://extensions), enable Developer Mode, click 'Load unpacked' and select the extension/ folder. On Firefox load via about:debugging.",
    closeBtn: "Close",
  },
};
