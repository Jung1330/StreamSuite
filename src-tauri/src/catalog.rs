use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppCatalogEntry {
    pub id: String,
    pub name: String,
    pub category: String, // "pc" | "android" | "other"
    pub icon: String,
    pub repo: String,
    pub exe_candidates: Vec<String>,
    pub process_names: Vec<String>,
    pub default_filename: String,
    pub has_extensions: bool,
    pub desc_tr: String,
    pub desc_en: String,
    pub notes_tr: String,
    pub notes_en: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CachedReleaseInfo {
    pub latest_version: String,
    pub release_notes: String,
    pub asset_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SuiteState {
    pub installed_versions: HashMap<String, String>,
    pub release_cache: HashMap<String, CachedReleaseInfo>,
    pub last_checked_unix: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppViewItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub icon: String,
    pub repo: String,
    pub desc_tr: String,
    pub desc_en: String,
    pub notes_tr: String,
    pub notes_en: String,
    pub has_extensions: bool,
    pub installed: bool,
    pub running: bool,
    pub installed_path: Option<String>,
    pub file_size: Option<u64>,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub download_url: Option<String>,
    pub release_page_url: String,
    pub update_available: bool,
}

pub fn get_suite_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            // In `cargo run` / `tauri dev`, current_exe is inside target/debug; still keep portable behavior
            // unless an explicit STREAMSUITE_DIR override is provided for testing.
            if let Ok(override_dir) = std::env::var("STREAMSUITE_DIR") {
                let p = PathBuf::from(override_dir);
                if p.exists() {
                    return p;
                }
            }
            return parent.to_path_buf();
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

pub fn state_file_path(suite_dir: &Path) -> PathBuf {
    suite_dir.join("streamsuite-state.json")
}

pub fn load_state(suite_dir: &Path) -> SuiteState {
    let path = state_file_path(suite_dir);
    if let Ok(raw) = std::fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<SuiteState>(&raw) {
            return parsed;
        }
    }
    SuiteState::default()
}

pub fn save_state(suite_dir: &Path, state: &SuiteState) -> Result<(), String> {
    let path = state_file_path(suite_dir);
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("State yazilamadi: {e}"))
}

pub fn find_installed_binary(suite_dir: &Path, entry: &AppCatalogEntry) -> Option<PathBuf> {
    for rel in &entry.exe_candidates {
        let candidate = suite_dir.join(rel);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn default_catalog() -> Vec<AppCatalogEntry> {
    vec![
        AppCatalogEntry {
            id: "limitpc".into(),
            name: "StreamLimitPC".into(),
            category: "pc".into(),
            icon: "shield".into(),
            repo: "Jung1330/StreamLimitPC".into(),
            exe_candidates: vec![
                "StreamBlocker.exe".into(),
                "streamlimit-ui.exe".into(),
                "StreamLimitPC.exe".into(),
                "StreamLimitPC/streamlimit-ui.exe".into(),
            ],
            process_names: vec![
                "streamblocker.exe".into(),
                "streamlimit-ui.exe".into(),
                "streamlimitpc.exe".into(),
            ],
            default_filename: "StreamBlocker.exe".into(),
            has_extensions: false,
            desc_tr: "Windows WFP tabanlı uygulama bazlı ağ izolasyonu ve odak kalkanı.".into(),
            desc_en: "Windows WFP kernel-level per-app network isolation & focus guard.".into(),
            notes_tr: "Dynamic WFP oturumu, açık TCP bağlantılarını anında kesme ve canlı engellenen trafik akışı.".into(),
            notes_en: "Dynamic WFP session, instant TCP connection killer and live blocked traffic feed.".into(),
        },
        AppCatalogEntry {
            id: "audio".into(),
            name: "StreamAudio".into(),
            category: "pc".into(),
            icon: "audio".into(),
            repo: "Jung1330/StreamAudio".into(),
            exe_candidates: vec!["StreamAudio.exe".into(), "StreamAudio/StreamAudio.exe".into()],
            process_names: vec!["streamaudio.exe".into()],
            default_filename: "StreamAudio.exe".into(),
            has_extensions: false,
            desc_tr: "WASAPI uygulama bazlı canlı ses mikseri ve kısayolla cihaz geçişi.".into(),
            desc_en: "WASAPI per-app live audio mixer & hotkey output device switcher.".into(),
            notes_tr: "Sürücüsüz WASAPI ses kontrolü, canlı peak meter ve kulaklık ↔ hoparlör kısayolu.".into(),
            notes_en: "Driverless WASAPI audio control, live peak meter and headset/speaker hotkey.".into(),
        },
        AppCatalogEntry {
            id: "lol".into(),
            name: "StreamLoL".into(),
            category: "pc".into(),
            icon: "sword".into(),
            repo: "Jung1330/StreamLoL".into(),
            exe_candidates: vec!["StreamLoL.exe".into(), "StreamLoL/StreamLoL.exe".into()],
            process_names: vec!["streamlol.exe".into()],
            default_filename: "StreamLoL.exe".into(),
            has_extensions: false,
            desc_tr: "LCU canlı Counter-Pick önerici, otomatik hover, auto-accept ve ban.".into(),
            desc_en: "LCU live Counter-Pick advisor, auto-hover, auto-accept & auto-ban.".into(),
            notes_tr: "Vanguard dostu saf LCU bağlantısı ve canlı StreamLoL-API desteği.".into(),
            notes_en: "Vanguard-safe pure LCU connection with live StreamLoL-API support.".into(),
        },
        AppCatalogEntry {
            id: "boost".into(),
            name: "StreamBoost".into(),
            category: "pc".into(),
            icon: "zap".into(),
            repo: "Jung1330/StreamBoost".into(),
            exe_candidates: vec!["StreamBoost.exe".into(), "StreamBoost/StreamBoost.exe".into()],
            process_names: vec!["streamboost.exe".into()],
            default_filename: "StreamBoost.exe".into(),
            has_extensions: false,
            desc_tr: "Oyun algılayınca CPU önceliği, çekirdek ataması ve arka plan EcoQoS.".into(),
            desc_en: "Automatic game CPU priority, core affinity & background EcoQoS.".into(),
            notes_tr: "Oyun kapanınca güç planı ve öncelik ayarlarını otomatik geri alır.".into(),
            notes_en: "Automatically restores power plan and priorities when the game exits.".into(),
        },
        AppCatalogEntry {
            id: "downloader".into(),
            name: "StreamDownloader".into(),
            category: "pc".into(),
            icon: "dl".into(),
            repo: "Jung1330/StreamDownloader".into(),
            exe_candidates: vec!["StreamDownloader.exe".into(), "StreamDownloader/StreamDownloader.exe".into()],
            process_names: vec!["streamdownloader.exe".into()],
            default_filename: "StreamDownloader.exe".into(),
            has_extensions: true,
            desc_tr: "Çoklu bağlantılı parçalı indirme yöneticisi + Chrome/Firefox uzantısı.".into(),
            desc_en: "Multi-connection segmented download manager + Chrome/Firefox extensions.".into(),
            notes_tr: "Duraklat/devam et, hız sınırlayıcı, otomatik kategorileme ve tarayıcı yakalama.".into(),
            notes_en: "Pause/resume, speed limiter, auto categorization and browser capture.".into(),
        },
        AppCatalogEntry {
            id: "clean".into(),
            name: "StreamClean".into(),
            category: "pc".into(),
            icon: "clean".into(),
            repo: "Jung1330/StreamClean".into(),
            exe_candidates: vec!["StreamClean.exe".into(), "StreamClean/StreamClean.exe".into()],
            process_names: vec!["streamclean.exe".into()],
            default_filename: "StreamClean.exe".into(),
            has_extensions: false,
            desc_tr: "Oyuncu GPU shader cache, launcher log ve güvenli disk temizleyici.".into(),
            desc_en: "Gamer GPU shader cache, launcher logs & safe disk cleaner.".into(),
            notes_tr: "Sadece güvenli whitelist klasörleri ve paralel Rust taraması.".into(),
            notes_en: "Safe whitelist-only paths with fast parallel Rust scanning.".into(),
        },
        AppCatalogEntry {
            id: "share".into(),
            name: "StreamShare".into(),
            category: "pc".into(),
            icon: "share".into(),
            repo: "Jung1330/StreamShare".into(),
            exe_candidates: vec!["StreamShare.exe".into(), "StreamShare/StreamShare.exe".into()],
            process_names: vec!["streamshare.exe".into()],
            default_filename: "StreamShare.exe".into(),
            has_extensions: false,
            desc_tr: "İnternetsiz yerel Wi-Fi/Hotspot PC ↔ Android hızlı veri transferi.".into(),
            desc_en: "Offline LAN/Hotspot PC ↔ Android fast file & clipboard transfer.".into(),
            notes_tr: "Yerleşik WebDrop tarayıcı paylaşımı, SHA-256 doğrulama ve QR/PIN eşleştirme.".into(),
            notes_en: "Built-in WebDrop browser sharing, SHA-256 verification and QR/PIN pairing.".into(),
        },
        AppCatalogEntry {
            id: "close".into(),
            name: "StreamClose".into(),
            category: "pc".into(),
            icon: "bat".into(),
            repo: "Jung1330/StreamClose".into(),
            exe_candidates: vec!["StreamClose.exe".into(), "StreamClose/StreamClose.exe".into()],
            process_names: vec!["streamclose.exe".into()],
            default_filename: "StreamClose.exe".into(),
            has_extensions: false,
            desc_tr: "Oturum boyunca gereksiz uygulamaları kapalı tutan batarya koruyucu.".into(),
            desc_en: "Session-based background app guard & laptop battery saver.".into(),
            notes_tr: "Win32 EcoQoS verimlilik modu ve güç tasarrufu planı geçişi.".into(),
            notes_en: "Win32 EcoQoS efficiency mode and automatic power-saver plan switching.".into(),
        },
        AppCatalogEntry {
            id: "sub".into(),
            name: "StreamSub".into(),
            category: "pc".into(),
            icon: "sub".into(),
            repo: "Jung1330/StreamSub".into(),
            exe_candidates: vec!["StreamSub.exe".into(), "StreamSub/StreamSub.exe".into()],
            process_names: vec!["streamsub.exe".into()],
            default_filename: "StreamSub.exe".into(),
            has_extensions: false,
            desc_tr: "WASAPI loopback ile canlı yerel AI altyazı ve anlık çeviri overlay.".into(),
            desc_en: "Live WASAPI loopback local AI captions & translation overlay.".into(),
            notes_tr: "Click-through şeffaf altyazı katmanı ve yerel Whisper desteği.".into(),
            notes_en: "Click-through transparent subtitle overlay with local Whisper support.".into(),
        },
        AppCatalogEntry {
            id: "uninstall".into(),
            name: "StreamUninstall".into(),
            category: "pc".into(),
            icon: "clean".into(),
            repo: "Jung1330/StreamUninstall".into(),
            exe_candidates: vec!["StreamUninstall.exe".into(), "StreamUninstall/StreamUninstall.exe".into()],
            process_names: vec!["streamuninstall.exe".into()],
            default_filename: "StreamUninstall.exe".into(),
            has_extensions: false,
            desc_tr: "Program kaldırıcı, sahipsiz kalıntı avcısı ve kurulum izleyici.".into(),
            desc_en: "Clean uninstaller, orphaned leftover scanner & install monitor.".into(),
            notes_tr: "AppData/LocalLow/Regedit artık taraması ve güvenli Geri Dönüşüm Kutusu silme.".into(),
            notes_en: "AppData/LocalLow/Registry leftover scan with safe Recycle Bin deletion.".into(),
        },
        AppCatalogEntry {
            id: "disk".into(),
            name: "StreamDisk".into(),
            category: "pc".into(),
            icon: "disk".into(),
            repo: "Jung1330/StreamDisk".into(),
            exe_candidates: vec!["StreamDisk.exe".into(), "StreamDisk/StreamDisk.exe".into()],
            process_names: vec!["streamdisk.exe".into()],
            default_filename: "StreamDisk.exe".into(),
            has_extensions: false,
            desc_tr: "İnteraktif Treemap görsel disk, kopya dosya ve büyüme analizörü.".into(),
            desc_en: "Interactive Treemap visual disk, duplicate & growth analyzer.".into(),
            notes_tr: "Çok çekirdekli hızlı paralel tarama ve görsel blok haritası.".into(),
            notes_en: "Multi-core parallel drive scan and interactive visual treemap.".into(),
        },
        AppCatalogEntry {
            id: "pdf".into(),
            name: "StreamPDF".into(),
            category: "pc".into(),
            icon: "pdf".into(),
            repo: "Jung1330/StreamPDF".into(),
            exe_candidates: vec!["StreamPDF.exe".into(), "StreamPDF/StreamPDF.exe".into()],
            process_names: vec!["streampdf.exe".into()],
            default_filename: "StreamPDF.exe".into(),
            has_extensions: false,
            desc_tr: "%100 offline PDF birleştir, böl, sıkıştır, döndür ve görsel çevirici.".into(),
            desc_en: "100% offline PDF merge, split, compress, rotate & image converter.".into(),
            notes_tr: "İnternete dosya yüklemeden tamamen yerel PDF araç seti.".into(),
            notes_en: "Fully local PDF toolkit without uploading any files online.".into(),
        },
        AppCatalogEntry {
            id: "translate".into(),
            name: "StreamTranslate".into(),
            category: "pc".into(),
            icon: "tr".into(),
            repo: "Jung1330/StreamTranslate".into(),
            exe_candidates: vec!["StreamTranslate.exe".into(), "StreamTranslate/StreamTranslate.exe".into()],
            process_names: vec!["streamtranslate.exe".into()],
            default_filename: "StreamTranslate.exe".into(),
            has_extensions: false,
            desc_tr: "Kısayolla imleç yanında anlık çeviri popup ve offline ekran OCR.".into(),
            desc_en: "Hotkey cursor-side translation popup & offline screen OCR.".into(),
            notes_tr: "Çift yönlü otomatik dil algılama, yerinde çeviri ve kelime defteri.".into(),
            notes_en: "Two-way auto language detection, write-back mode and vocabulary book.".into(),
        },
        AppCatalogEntry {
            id: "guard".into(),
            name: "StreamGuard".into(),
            category: "pc".into(),
            icon: "shield".into(),
            repo: "Jung1330/StreamGuard".into(),
            exe_candidates: vec!["StreamGuard.exe".into(), "StreamGuard/StreamGuard.exe".into()],
            process_names: vec!["streamguard.exe".into()],
            default_filename: "StreamGuard.exe".into(),
            has_extensions: false,
            desc_tr: "Sistem ve gizlilik koruma yardımcısı.".into(),
            desc_en: "System and privacy protection utility.".into(),
            notes_tr: "Portable yerel güvenlik yardımcı aracı.".into(),
            notes_en: "Portable local security companion utility.".into(),
        },
        AppCatalogEntry {
            id: "limitmobile".into(),
            name: "StreamLimitMobile".into(),
            category: "android".into(),
            icon: "phone".into(),
            repo: "Jung1330/StreamLimitMobile".into(),
            exe_candidates: vec!["StreamLimitMobile.apk".into(), "StreamLimitMobile-release.apk".into()],
            process_names: vec![],
            default_filename: "StreamLimitMobile.apk".into(),
            has_extensions: false,
            desc_tr: "Root gerektirmeyen Android VpnService ağ izolasyon ve hotspot kalkanı.".into(),
            desc_en: "No-root Android VpnService whitelist firewall & hotspot shield.".into(),
            notes_tr: "QR kodu telefonla okutarak son APK sürümünü doğrudan indirebilirsin.".into(),
            notes_en: "Scan the QR code with your phone to download the latest APK directly.".into(),
        },
        AppCatalogEntry {
            id: "streamtest".into(),
            name: "StreamTest".into(),
            category: "other".into(),
            icon: "film".into(),
            repo: "Jung1330/StreamTest".into(),
            exe_candidates: vec![],
            process_names: vec![],
            default_filename: "".into(),
            has_extensions: false,
            desc_tr: "Cloudstream Türkçe dizi, anime ve drama eklenti deposu.".into(),
            desc_en: "Cloudstream Turkish series, anime & drama extension repository.".into(),
            notes_tr: "GitHub deposu üzerinden Cloudstream içine tek tıkla eklenir.".into(),
            notes_en: "Add directly to Cloudstream via the GitHub repository URL.".into(),
        },
    ]
}
