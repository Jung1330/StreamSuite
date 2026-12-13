use crate::models::{AudioPreset, PersistedState};
use std::fs;
use std::path::{Path, PathBuf};

pub fn builtin_presets() -> Vec<AudioPreset> {
    vec![
        AudioPreset {
            id: "flat".to_string(),
            name: "Flat".to_string(),
            builtin: true,
            boost_percent: 100.0,
            bass_boost_db: 0.0,
            voice_clarity: false,
            eq_bands: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        },
        AudioPreset {
            id: "fps_gaming".to_string(),
            name: "FPS Gaming".to_string(),
            builtin: true,
            boost_percent: 150.0,
            bass_boost_db: 0.0,
            voice_clarity: true,
            eq_bands: [-2.0, -1.5, -1.0, 0.0, 1.0, 2.5, 4.5, 5.5, 4.0, 2.0],
        },
        AudioPreset {
            id: "cinema".to_string(),
            name: "Cinema / Series".to_string(),
            builtin: true,
            boost_percent: 140.0,
            bass_boost_db: 3.0,
            voice_clarity: true,
            eq_bands: [3.5, 4.0, 2.5, 0.5, -0.5, 1.0, 3.0, 3.5, 2.0, 1.5],
        },
        AudioPreset {
            id: "deep_bass".to_string(),
            name: "Deep Bass".to_string(),
            builtin: true,
            boost_percent: 130.0,
            bass_boost_db: 6.0,
            voice_clarity: false,
            eq_bands: [6.0, 7.0, 5.0, 2.0, -1.0, -0.5, 0.5, 1.5, 2.0, 1.5],
        },
        AudioPreset {
            id: "night_mode".to_string(),
            name: "Night Mode".to_string(),
            builtin: true,
            boost_percent: 120.0,
            bass_boost_db: 0.0,
            voice_clarity: true,
            eq_bands: [-5.0, -4.0, -2.0, 0.5, 2.0, 3.0, 3.5, 2.0, -1.5, -3.0],
        },
        AudioPreset {
            id: "music".to_string(),
            name: "Music".to_string(),
            builtin: true,
            boost_percent: 125.0,
            bass_boost_db: 2.0,
            voice_clarity: false,
            eq_bands: [2.5, 3.5, 2.0, 0.5, -0.5, 0.5, 1.5, 2.5, 3.5, 3.0],
        },
    ]
}

pub fn state_file_path() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("StreamAmp").join("state.json");
    }
    std::env::temp_dir().join("StreamAmp").join("state.json")
}

pub fn load_state_from(path: &Path) -> PersistedState {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<PersistedState>(&raw).unwrap_or_default(),
        Err(_) => PersistedState::default(),
    }
}

pub fn save_state_to(path: &Path, state: &PersistedState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

pub fn load_state() -> PersistedState {
    load_state_from(&state_file_path())
}

pub fn save_state(state: &PersistedState) {
    let _ = save_state_to(&state_file_path(), state);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::AudioSettings;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_builtin_presets_count_and_ids() {
        let presets = builtin_presets();
        assert_eq!(presets.len(), 6);
        let ids: Vec<&str> = presets.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(
            ids,
            vec!["flat", "fps_gaming", "cinema", "deep_bass", "night_mode", "music"]
        );
    }

    #[test]
    fn test_state_roundtrip_persistence() {
        let uniq = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir()
            .join(format!("streamamp_state_test_{uniq}"))
            .join("state.json");

        let mut state = PersistedState::default();
        state.language = "en".to_string();
        state.global_settings.boost_percent = 240.0;
        state.device_profiles.insert(
            "dev-headset".to_string(),
            AudioSettings {
                boost_percent: 180.0,
                bass_boost_db: 4.5,
                ..AudioSettings::default()
            },
        );

        save_state_to(&path, &state).unwrap();
        let loaded = load_state_from(&path);
        assert_eq!(loaded.language, "en");
        assert!((loaded.global_settings.boost_percent - 240.0).abs() < 1e-4);
        assert!((loaded.device_profiles["dev-headset"].bass_boost_db - 4.5).abs() < 1e-4);

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }
}
