use crate::models::{AppSettings, HistoryItem, VocabItem};
use std::fs;
use std::path::PathBuf;

pub const MAX_HISTORY_ITEMS: usize = 50;

fn app_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("StreamTranslate");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn load_settings() -> AppSettings {
    let path = app_data_dir().join("settings.json");
    match fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
        Err(_) => AppSettings::default(),
    }
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = app_data_dir().join("settings.json");
    let data = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, data).map_err(|e| e.to_string())
}

pub fn load_history() -> Vec<HistoryItem> {
    let path = app_data_dir().join("history.json");
    match fs::read_to_string(&path) {
        Ok(content) => {
            let mut items: Vec<HistoryItem> = serde_json::from_str(&content).unwrap_or_default();
            items.truncate(MAX_HISTORY_ITEMS);
            items
        }
        Err(_) => Vec::new(),
    }
}

pub fn save_history(items: &[HistoryItem]) -> Result<(), String> {
    let path = app_data_dir().join("history.json");
    let slice = if items.len() > MAX_HISTORY_ITEMS {
        &items[..MAX_HISTORY_ITEMS]
    } else {
        items
    };
    let data = serde_json::to_string_pretty(slice).map_err(|e| e.to_string())?;
    fs::write(path, data).map_err(|e| e.to_string())
}

pub fn load_vocab() -> Vec<VocabItem> {
    let path = app_data_dir().join("vocab.json");
    match fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

pub fn save_vocab(items: &[VocabItem]) -> Result<(), String> {
    let path = app_data_dir().join("vocab.json");
    let data = serde_json::to_string_pretty(items).map_err(|e| e.to_string())?;
    fs::write(path, data).map_err(|e| e.to_string())
}

fn csv_escape(field: &str) -> String {
    let cleaned = field.replace('\r', " ").replace('\n', " ");
    if cleaned.contains(',') || cleaned.contains('"') || cleaned.contains(';') {
        format!("\"{}\"", cleaned.replace('"', "\"\""))
    } else {
        cleaned
    }
}

/// Exports saved vocabulary into an Anki-compatible UTF-8 CSV (Front, Back, Tags)
/// on the user's Desktop (falling back to app data dir if Desktop doesn't exist).
pub fn export_vocab_to_csv(items: &[VocabItem]) -> Result<String, String> {
    if items.is_empty() {
        return Err("Kelime defteri boş.".to_string());
    }

    let desktop = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .map(|p| p.join("Desktop"))
        .filter(|p| p.exists())
        .unwrap_or_else(app_data_dir);

    let out_path = desktop.join("StreamTranslate_Anki.csv");

    // UTF-8 BOM for seamless Anki & Excel UTF-8 Turkish character support
    let mut csv = String::from("\u{FEFF}Front,Back,Tags\n");
    for item in items {
        let back = if item.pos_summary.trim().is_empty() {
            item.translated_text.clone()
        } else {
            format!("{} | {}", item.translated_text, item.pos_summary.trim())
        };
        let tags = format!(
            "StreamTranslate {}-{}",
            item.source_lang.to_lowercase(),
            item.target_lang.to_lowercase()
        );
        csv.push_str(&format!(
            "{},{},{}\n",
            csv_escape(&item.source_text),
            csv_escape(&back),
            csv_escape(&tags)
        ));
    }

    fs::write(&out_path, csv).map_err(|e| format!("CSV yazılamadı: {}", e))?;
    Ok(out_path.to_string_lossy().to_string())
}
