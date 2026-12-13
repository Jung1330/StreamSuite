use std::fs;
use std::path::PathBuf;

use crate::models::SessionConfig;
use crate::safety::{is_protected_name, normalize_exe_name};

fn config_path() -> Option<PathBuf> {
    dirs::config_dir().map(|dir| dir.join("StreamClose").join("config.json"))
}

pub fn sanitize_config(mut cfg: SessionConfig) -> SessionConfig {
    cfg.poll_interval_secs = cfg.poll_interval_secs.clamp(3, 5);

    // Strip any protected processes and deduplicate
    let mut clean_close = Vec::new();
    for item in cfg.close_list {
        let norm = normalize_exe_name(&item);
        if !is_protected_name(&norm) && !clean_close.contains(&norm) {
            clean_close.push(norm);
        }
    }

    let mut clean_eco = Vec::new();
    for item in cfg.eco_list {
        let norm = normalize_exe_name(&item);
        if !is_protected_name(&norm)
            && !clean_close.contains(&norm)
            && !clean_eco.contains(&norm)
        {
            clean_eco.push(norm);
        }
    }

    cfg.close_list = clean_close;
    cfg.eco_list = clean_eco;

    if cfg.language != "tr" && cfg.language != "en" {
        cfg.language = "tr".into();
    }

    cfg
}

pub fn load_config() -> SessionConfig {
    let Some(path) = config_path() else {
        return SessionConfig::default();
    };
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<SessionConfig>(&raw)
            .map(sanitize_config)
            .unwrap_or_default(),
        Err(_) => SessionConfig::default(),
    }
}

pub fn save_config(cfg: &SessionConfig) -> Result<(), String> {
    let Some(path) = config_path() else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(())
}
