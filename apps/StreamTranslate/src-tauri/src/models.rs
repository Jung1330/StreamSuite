use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum TranslationProvider {
    Free,
    Deepl,
    Openai,
}

impl Default for TranslationProvider {
    fn default() -> Self {
        Self::Free
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub ui_lang: String,
    pub shortcut: String,
    pub ocr_shortcut: String,
    pub writeback_shortcut: String,
    pub double_ctrl_c: bool,
    pub auto_copy_on_shortcut: bool,
    pub provider: TranslationProvider,
    pub default_target: String, // "smart" or ISO code like "tr", "en", "de"
    pub deepl_api_key: String,
    pub deepl_use_pro: bool,
    pub openai_api_key: String,
    pub openai_base_url: String,
    pub openai_model: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ui_lang: "tr".to_string(),
            shortcut: "Ctrl+Alt+T".to_string(),
            ocr_shortcut: "Ctrl+Alt+O".to_string(),
            writeback_shortcut: "Ctrl+Alt+W".to_string(),
            double_ctrl_c: false,
            auto_copy_on_shortcut: true,
            provider: TranslationProvider::Free,
            default_target: "smart".to_string(),
            deepl_api_key: String::new(),
            deepl_use_pro: false,
            openai_api_key: String::new(),
            openai_base_url: "https://api.openai.com/v1/chat/completions".to_string(),
            openai_model: "gpt-4o-mini".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslateRequest {
    pub text: String,
    pub source_lang: String, // "auto" or ISO code
    pub target_lang: String, // "smart" or ISO code
    #[serde(default = "default_true")]
    pub save_history: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictEntry {
    pub pos: String,
    pub terms: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslateResponse {
    pub source_text: String,
    pub translated_text: String,
    pub detected_source_lang: String,
    pub target_lang: String,
    pub provider: String,
    pub cached: bool,
    pub latency_ms: u64,
    #[serde(default)]
    pub dict_entries: Vec<DictEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryItem {
    pub id: String,
    pub source_text: String,
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    pub provider: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VocabItem {
    pub id: String,
    pub source_text: String,
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(default)]
    pub pos_summary: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToggleVocabRequest {
    pub source_text: String,
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(default)]
    pub pos_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToggleVocabResponse {
    pub saved: bool,
    pub items: Vec<VocabItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PopupTriggerPayload {
    pub text: String,
    pub request_id: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenMainPayload {
    pub text: String,
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrOverlayPayload {
    pub vx: i32,
    pub vy: i32,
    pub vw: i32,
    pub vh: i32,
}
