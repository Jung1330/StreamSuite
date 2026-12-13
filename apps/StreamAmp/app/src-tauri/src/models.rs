use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const EQ_BAND_FREQUENCIES: [u32; 10] = [
    31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioSettings {
    /// 100.0 (0 dB) ..= 500.0 (+24 dB)
    pub boost_percent: f32,
    /// When true, bypasses all boost/EQ processing (100% normal)
    pub bypassed: bool,
    /// 0.0 ..= 12.0 dB (80 Hz Low-Shelf)
    pub bass_boost_db: f32,
    /// Gentle 2-4 kHz presence enhancement for dialogue/Discord
    pub voice_clarity: bool,
    /// 10-Band EQ gains in dB (-12.0 ..= +12.0)
    pub eq_bands: [f32; 10],
    /// Active preset identifier ("flat", "fps_gaming", "custom", etc.)
    pub active_preset_id: String,
    /// Clipping Guard (Safe Ceiling protection)
    pub clipping_guard: bool,
    /// Safe ceiling limit in dB (default 15.0, range 6.0 ..= 22.0)
    pub safe_ceiling_db: f32,
}

impl Default for AudioSettings {
    fn default() -> Self {
        Self {
            boost_percent: 100.0,
            bypassed: false,
            bass_boost_db: 0.0,
            voice_clarity: false,
            eq_bands: [0.0; 10],
            active_preset_id: "flat".to_string(),
            clipping_guard: true,
            safe_ceiling_db: 15.0,
        }
    }
}

impl AudioSettings {
    pub fn sanitized(mut self) -> Self {
        self.boost_percent = self.boost_percent.clamp(100.0, 500.0);
        self.bass_boost_db = self.bass_boost_db.clamp(0.0, 12.0);
        self.safe_ceiling_db = self.safe_ceiling_db.clamp(6.0, 22.0);
        for band in &mut self.eq_bands {
            *band = band.clamp(-12.0, 12.0);
        }
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioPreset {
    pub id: String,
    pub name: String,
    pub builtin: bool,
    pub boost_percent: f32,
    pub bass_boost_db: f32,
    pub voice_clarity: bool,
    pub eq_bands: [f32; 10],
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    /// "headphones" | "speaker" | "monitor" | "bluetooth" | "audio"
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApoStatus {
    pub installed: bool,
    pub config_path: String,
    pub streamamp_path: String,
    pub include_active: bool,
    pub writable: bool,
    pub last_write_ms: f64,
    pub effective_preamp_db: f32,
    pub guard_reduction_db: f32,
    pub error: Option<String>,
}

impl Default for ApoStatus {
    fn default() -> Self {
        Self {
            installed: false,
            config_path: r"C:\Program Files\EqualizerAPO\config\config.txt".to_string(),
            streamamp_path: r"C:\Program Files\EqualizerAPO\config\streamamp.txt".to_string(),
            include_active: false,
            writable: false,
            last_write_ms: 0.0,
            effective_preamp_db: 0.0,
            guard_reduction_db: 0.0,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PeakData {
    pub left: f32,
    pub right: f32,
    pub master: f32,
    pub clipping: bool,
    pub endpoint_volume: f32,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    pub language: String,
    pub per_device_profiles: bool,
    pub selected_device_id: Option<String>,
    pub global_settings: AudioSettings,
    pub device_profiles: HashMap<String, AudioSettings>,
    pub custom_presets: Vec<AudioPreset>,
}

impl Default for PersistedState {
    fn default() -> Self {
        Self {
            language: "tr".to_string(),
            per_device_profiles: true,
            selected_device_id: None,
            global_settings: AudioSettings::default(),
            device_profiles: HashMap::new(),
            custom_presets: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub settings: AudioSettings,
    pub language: String,
    pub per_device_profiles: bool,
    pub active_device_id: Option<String>,
    pub active_device_name: Option<String>,
    pub devices: Vec<AudioDevice>,
    pub builtin_presets: Vec<AudioPreset>,
    pub custom_presets: Vec<AudioPreset>,
    pub device_profile_ids: Vec<String>,
    pub apo_status: ApoStatus,
}
