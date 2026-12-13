use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WallpaperKind {
    Video,
    Image,
    Html,
    Builtin,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperItem {
    pub id: String,
    pub name: String,
    pub kind: WallpaperKind,
    /// Built-in template key (`aurora` | `starfield` | `clock`) or absolute local file path.
    pub source: String,
    /// Browser-loadable custom protocol URL (`http://streamwall.localhost/fs/...`) for local media.
    #[serde(default)]
    pub media_url: Option<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default)]
    pub added_at: u64,
    #[serde(default)]
    pub extension: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSettings {
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default)]
    pub volume: f64,
    #[serde(default = "default_true")]
    pub muted: bool,
    #[serde(default = "default_fit")]
    pub fit: String,
}

fn default_speed() -> f64 {
    1.0
}

fn default_true() -> bool {
    true
}

fn default_fit() -> String {
    "cover".to_string()
}

fn default_language() -> String {
    "tr".to_string()
}

impl Default for PlaybackSettings {
    fn default() -> Self {
        Self {
            speed: 1.0,
            volume: 0.0,
            muted: true,
            fit: "cover".to_string(),
        }
    }
}

impl PlaybackSettings {
    pub fn sanitized(mut self) -> Self {
        self.speed = self.speed.clamp(0.5, 2.0);
        self.volume = self.volume.clamp(0.0, 1.0);
        if !matches!(self.fit.as_str(), "cover" | "contain" | "fill") {
            self.fit = "cover".to_string();
        }
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_true")]
    pub pause_on_fullscreen: bool,
    #[serde(default)]
    pub pause_on_maximized: bool,
    #[serde(default = "default_true")]
    pub pause_on_battery: bool,
    #[serde(default)]
    pub playback: PlaybackSettings,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "tr".to_string(),
            pause_on_fullscreen: true,
            pause_on_maximized: false,
            pause_on_battery: true,
            playback: PlaybackSettings::default(),
            minimize_to_tray: true,
        }
    }
}

impl AppSettings {
    pub fn sanitized(mut self) -> Self {
        if !matches!(self.language.as_str(), "tr" | "en") {
            self.language = "tr".to_string();
        }
        self.playback = self.playback.sanitized();
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryData {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub wallpapers: Vec<WallpaperItem>,
    #[serde(default)]
    pub assignments: HashMap<String, String>,
    #[serde(default)]
    pub settings: AppSettings,
}

fn default_version() -> u32 {
    1
}

impl Default for LibraryData {
    fn default() -> Self {
        Self {
            version: 1,
            wallpapers: Vec::new(),
            assignments: HashMap::new(),
            settings: AppSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PauseReason {
    None,
    Manual,
    Fullscreen,
    Maximized,
    Battery,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub active_monitors: Vec<String>,
    pub is_running: bool,
    pub is_paused: bool,
    pub manual_paused: bool,
    pub pause_reason: PauseReason,
    pub on_battery: bool,
    pub fullscreen_detected: bool,
    pub maximized_detected: bool,
    pub desktop_mode: String,
}

impl Default for EngineStatus {
    fn default() -> Self {
        Self {
            active_monitors: Vec::new(),
            is_running: false,
            is_paused: false,
            manual_paused: false,
            pause_reason: PauseReason::None,
            on_battery: false,
            fullscreen_detected: false,
            maximized_detected: false,
            desktop_mode: "idle".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapState {
    pub library: LibraryData,
    pub monitors: Vec<MonitorInfo>,
    pub status: EngineStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorRenderPayload {
    pub monitor_id: String,
    pub wallpaper: Option<WallpaperItem>,
    pub playback: PlaybackSettings,
    pub paused: bool,
    pub language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PauseStateEvent {
    pub paused: bool,
    pub reason: PauseReason,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_playback_and_app_settings_bounds() {
        let mut settings = AppSettings::default();
        settings.language = "fr".into();
        settings.playback.speed = 9.5;
        settings.playback.volume = -0.4;
        settings.playback.fit = "stretch".into();

        let clean = settings.sanitized();
        assert_eq!(clean.language, "tr");
        assert_eq!(clean.playback.speed, 2.0);
        assert_eq!(clean.playback.volume, 0.0);
        assert_eq!(clean.playback.fit, "cover");
    }
}
