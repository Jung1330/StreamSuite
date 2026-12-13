use crate::models::{AppSettings, DownloadItem, DownloadStatus};
use std::fs;
use std::path::PathBuf;

pub struct Storage {
    base_dir: PathBuf,
}

impl Storage {
    pub fn new() -> Self {
        let base_dir = dirs::config_dir()
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
            .join("StreamDownloader");

        let _ = fs::create_dir_all(&base_dir);
        Self { base_dir }
    }

    fn downloads_path(&self) -> PathBuf {
        self.base_dir.join("downloads.json")
    }

    fn settings_path(&self) -> PathBuf {
        self.base_dir.join("settings.json")
    }

    pub fn load_settings(&self) -> AppSettings {
        let path = self.settings_path();
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(mut settings) = serde_json::from_str::<AppSettings>(&content) {
                settings.default_segments = settings.default_segments.clamp(1, 16);
                if settings.api_port == 0 {
                    settings.api_port = 45990;
                }
                return settings;
            }
        }
        let defaults = AppSettings::default();
        let _ = self.save_settings(&defaults);
        defaults
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let path = self.settings_path();
        let tmp = self.base_dir.join("settings.json.tmp");
        let data = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        fs::write(&tmp, data).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn load_downloads(&self) -> Vec<DownloadItem> {
        let path = self.downloads_path();
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(mut items) = serde_json::from_str::<Vec<DownloadItem>>(&content) {
                // Any download that was active when app closed should come back as Paused
                for item in &mut items {
                    if item.status == DownloadStatus::Downloading
                        || item.status == DownloadStatus::Queued
                    {
                        item.status = DownloadStatus::Paused;
                        item.speed_bps = 0;
                        item.eta_seconds = None;
                    }
                }
                return items;
            }
        }
        Vec::new()
    }

    pub fn save_downloads(&self, items: &[DownloadItem]) -> Result<(), String> {
        let path = self.downloads_path();
        let tmp = self.base_dir.join("downloads.json.tmp");
        let data = serde_json::to_string_pretty(items).map_err(|e| e.to_string())?;
        fs::write(&tmp, data).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(())
    }
}
