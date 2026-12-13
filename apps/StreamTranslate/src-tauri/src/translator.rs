use crate::models::{
    AppSettings, DictEntry, TranslateRequest, TranslateResponse, TranslationProvider,
};
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

const MAX_CACHE_ENTRIES: usize = 500;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct CacheKey {
    provider: String,
    source_lang: String,
    target_lang: String,
    text: String,
}

#[derive(Debug, Clone)]
struct CacheEntry {
    translated_text: String,
    detected_source_lang: String,
    resolved_target_lang: String,
    dict_entries: Vec<DictEntry>,
}

pub struct TranslationCache {
    map: HashMap<CacheKey, CacheEntry>,
    order: VecDeque<CacheKey>,
}

impl TranslationCache {
    pub fn new() -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
        }
    }

    fn get(&self, key: &CacheKey) -> Option<&CacheEntry> {
        self.map.get(key)
    }

    fn insert(&mut self, key: CacheKey, entry: CacheEntry) {
        if self.map.contains_key(&key) {
            self.map.insert(key, entry);
            return;
        }
        if self.order.len() >= MAX_CACHE_ENTRIES {
            if let Some(oldest) = self.order.pop_front() {
                self.map.remove(&oldest);
            }
        }
        self.order.push_back(key.clone());
        self.map.insert(key, entry);
    }

    pub fn clear(&mut self) {
        self.map.clear();
        self.order.clear();
    }

    pub fn len(&self) -> usize {
        self.map.len()
    }
}

pub fn build_http_client() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) StreamTranslate/1.0")
        .build()
        .unwrap_or_else(|_| Client::new())
}

/// Fast local heuristic to decide whether text is likely Turkish.
pub fn looks_turkish(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }

    let tr_specific_chars = ['ğ', 'Ğ', 'ş', 'Ş', 'ı', 'İ'];
    if trimmed.chars().any(|c| tr_specific_chars.contains(&c)) {
        return true;
    }

    let lower = trimmed.to_lowercase();
    let tr_words = [
        "ve", "bir", "bu", "için", "ile", "olarak", "ama", "fakat", "ancak",
        "merhaba", "nasıl", "nasılsın", "teşekkür", "teşekkürler", "evet", "hayır",
        "değil", "gibi", "daha", "çok", "az", "ben", "sen", "biz", "siz", "onlar",
        "nedir", "neden", "nerede", "ne zaman", "lütfen", "tamam", "selam", "güzel",
        "çünkü", "şimdi", "sonra", "önce", "büyük", "küçük", "yeni", "eski", "yapmak",
        "olmak", "gelmek", "gitmek", "istiyorum", "çeviri", "uygulama", "hata", "dosya",
    ];

    let mut hits = 0usize;
    let mut total_words = 0usize;
    for raw in lower.split(|c: char| !c.is_alphabetic()) {
        if raw.is_empty() {
            continue;
        }
        total_words += 1;
        if tr_words.contains(&raw) {
            hits += 1;
        }
    }

    if total_words == 0 {
        return false;
    }
    if total_words <= 3 {
        hits >= 1
    } else {
        hits >= 2 || (hits * 100 / total_words) >= 22
    }
}

fn provider_name(provider: &TranslationProvider) -> &'static str {
    match provider {
        TranslationProvider::Free => "free",
        TranslationProvider::Deepl => "deepl",
        TranslationProvider::Openai => "openai",
    }
}

fn is_single_word_query(text: &str) -> bool {
    let trimmed = text.trim();
    !trimmed.is_empty() && trimmed.len() <= 40 && !trimmed.contains(char::is_whitespace)
}

pub async fn translate(
    client: &Client,
    cache: &tokio::sync::Mutex<TranslationCache>,
    settings: &AppSettings,
    req: &TranslateRequest,
) -> Result<TranslateResponse, String> {
    let started = Instant::now();
    let clean_text = req.text.trim();
    if clean_text.is_empty() {
        return Err("Çevrilecek metin boş.".to_string());
    }

    let source_lang = if req.source_lang.trim().is_empty() {
        "auto".to_string()
    } else {
        req.source_lang.trim().to_string()
    };

    let requested_target = if req.target_lang.trim().is_empty() {
        "smart".to_string()
    } else {
        req.target_lang.trim().to_string()
    };

    let is_smart = requested_target.eq_ignore_ascii_case("smart");
    let mut target_lang = if is_smart {
        if source_lang.eq_ignore_ascii_case("tr") {
            "en".to_string()
        } else if source_lang.eq_ignore_ascii_case("auto") {
            if looks_turkish(clean_text) {
                "en".to_string()
            } else {
                "tr".to_string()
            }
        } else {
            "tr".to_string()
        }
    } else {
        requested_target.clone()
    };

    let p_name = provider_name(&settings.provider).to_string();
    let cache_key = CacheKey {
        provider: p_name.clone(),
        source_lang: source_lang.clone(),
        target_lang: requested_target.clone(),
        text: clean_text.to_string(),
    };

    // Fast path: check in-memory cache
    {
        let guard = cache.lock().await;
        if let Some(hit) = guard.get(&cache_key) {
            return Ok(TranslateResponse {
                source_text: clean_text.to_string(),
                translated_text: hit.translated_text.clone(),
                detected_source_lang: hit.detected_source_lang.clone(),
                target_lang: hit.resolved_target_lang.clone(),
                provider: p_name,
                cached: true,
                latency_ms: started.elapsed().as_millis() as u64,
                dict_entries: hit.dict_entries.clone(),
            });
        }
    }

    // Call provider
    let (mut translated, mut detected, mut dict_entries) = call_provider(
        client,
        settings,
        clean_text,
        &source_lang,
        &target_lang,
    )
    .await?;

    // Smart correction: if provider detected that source == target, flip target automatically
    if is_smart && source_lang.eq_ignore_ascii_case("auto") {
        let det_norm = detected.to_lowercase();
        let tgt_norm = target_lang.to_lowercase();
        if det_norm == "tr" && tgt_norm == "tr" {
            target_lang = "en".to_string();
            let (t2, d2, dict2) =
                call_provider(client, settings, clean_text, "tr", &target_lang).await?;
            translated = t2;
            detected = d2;
            dict_entries = dict2;
        } else if det_norm != "tr" && !det_norm.is_empty() && tgt_norm == "en" && det_norm == "en" {
            target_lang = "tr".to_string();
            let (t2, d2, dict2) =
                call_provider(client, settings, clean_text, "en", &target_lang).await?;
            translated = t2;
            detected = d2;
            dict_entries = dict2;
        }
    }

    // For single-word queries on non-Free providers, optionally enrich with lightweight dictionary entries
    if dict_entries.is_empty()
        && is_single_word_query(clean_text)
        && settings.provider != TranslationProvider::Free
    {
        if let Ok((_, _, extra_dict)) =
            translate_google_gtx(client, clean_text, &detected, &target_lang).await
        {
            dict_entries = extra_dict;
        }
    }

    // Store in cache
    {
        let mut guard = cache.lock().await;
        guard.insert(
            cache_key,
            CacheEntry {
                translated_text: translated.clone(),
                detected_source_lang: detected.clone(),
                resolved_target_lang: target_lang.clone(),
                dict_entries: dict_entries.clone(),
            },
        );
    }

    Ok(TranslateResponse {
        source_text: clean_text.to_string(),
        translated_text: translated,
        detected_source_lang: detected,
        target_lang,
        provider: p_name,
        cached: false,
        latency_ms: started.elapsed().as_millis() as u64,
        dict_entries,
    })
}

async fn call_provider(
    client: &Client,
    settings: &AppSettings,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String, Vec<DictEntry>), String> {
    match settings.provider {
        TranslationProvider::Free => translate_free(client, text, source_lang, target_lang).await,
        TranslationProvider::Deepl => {
            let (t, d) = translate_deepl(client, settings, text, source_lang, target_lang).await?;
            Ok((t, d, Vec::new()))
        }
        TranslationProvider::Openai => {
            let (t, d) = translate_openai(client, settings, text, source_lang, target_lang).await?;
            Ok((t, d, Vec::new()))
        }
    }
}

async fn translate_free(
    client: &Client,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String, Vec<DictEntry>), String> {
    match translate_google_gtx(client, text, source_lang, target_lang).await {
        Ok(res) => Ok(res),
        Err(primary_err) => translate_mymemory(client, text, source_lang, target_lang)
            .await
            .map(|(t, d)| (t, d, Vec::new()))
            .map_err(|fallback_err| {
                format!(
                    "Çeviri servisine ulaşılamadı ({} / {})",
                    primary_err, fallback_err
                )
            }),
    }
}

fn parse_google_dict_entries(body: &Value) -> Vec<DictEntry> {
    let mut entries = Vec::new();
    let Some(dict_arr) = body.get(1).and_then(|v| v.as_array()) else {
        return entries;
    };

    for group in dict_arr.iter().take(4) {
        let Some(pos) = group.get(0).and_then(|v| v.as_str()) else {
            continue;
        };
        let mut terms = Vec::new();
        if let Some(arr) = group.get(1).and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(word) = item.as_str() {
                    let clean = word.trim();
                    if !clean.is_empty() && !terms.iter().any(|t: &String| t.eq_ignore_ascii_case(clean)) {
                        terms.push(clean.to_string());
                        if terms.len() >= 6 {
                            break;
                        }
                    }
                }
            }
        }
        if !terms.is_empty() {
            entries.push(DictEntry {
                pos: pos.trim().to_lowercase(),
                terms,
            });
        }
    }
    entries
}

async fn translate_google_gtx(
    client: &Client,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String, Vec<DictEntry>), String> {
    let encoded = urlencoding::encode(text);
    // dt=t for translation, dt=bd for bilingual dictionary (POS + alternative meanings on single words)
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl={}&tl={}&dt=t&dt=bd&q={}",
        urlencoding::encode(source_lang),
        urlencoding::encode(target_lang),
        encoded
    );

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("HTTP hatası: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("JSON ayrıştırma hatası: {}", e))?;

    let mut translated = String::new();
    if let Some(sentences) = body.get(0).and_then(|v| v.as_array()) {
        for seg in sentences {
            if let Some(part) = seg.get(0).and_then(|v| v.as_str()) {
                translated.push_str(part);
            }
        }
    }

    if translated.is_empty() {
        return Err("Boş çeviri yanıtı alındı".to_string());
    }

    let detected = body
        .get(2)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            if source_lang == "auto" {
                "auto".to_string()
            } else {
                source_lang.to_string()
            }
        });

    let dict_entries = if is_single_word_query(text) {
        parse_google_dict_entries(&body)
    } else {
        Vec::new()
    };

    Ok((translated, detected, dict_entries))
}

async fn translate_mymemory(
    client: &Client,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String), String> {
    let sl = if source_lang.eq_ignore_ascii_case("auto") {
        if looks_turkish(text) { "tr" } else { "en" }
    } else {
        source_lang
    };
    let langpair = format!("{}|{}", sl, target_lang);
    let url = format!(
        "https://api.mymemory.translated.net/get?q={}&langpair={}",
        urlencoding::encode(text),
        urlencoding::encode(&langpair)
    );

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("MyMemory HTTP hatası: {}", e))?;

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("MyMemory JSON hatası: {}", e))?;

    let translated = body
        .get("responseData")
        .and_then(|v| v.get("translatedText"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| "MyMemory yanıtı boş".to_string())?
        .to_string();

    Ok((translated, sl.to_string()))
}

fn to_deepl_lang(code: &str, is_target: bool) -> String {
    let lower = code.to_lowercase();
    match lower.as_str() {
        "en" if is_target => "EN-US".to_string(),
        "pt" if is_target => "PT-PT".to_string(),
        "zh-cn" | "zh" => "ZH".to_string(),
        other => other.to_uppercase(),
    }
}

async fn translate_deepl(
    client: &Client,
    settings: &AppSettings,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String), String> {
    let api_key = settings.deepl_api_key.trim();
    if api_key.is_empty() {
        return Err("DeepL API anahtarı ayarlanmamış. Ayarlar bölümünden ekleyin.".to_string());
    }

    let endpoint = if settings.deepl_use_pro {
        "https://api.deepl.com/v2/translate"
    } else {
        "https://api-free.deepl.com/v2/translate"
    };

    let mut payload = json!({
        "text": [text],
        "target_lang": to_deepl_lang(target_lang, true)
    });

    if !source_lang.eq_ignore_ascii_case("auto") {
        payload["source_lang"] = json!(to_deepl_lang(source_lang, false));
    }

    let resp = client
        .post(endpoint)
        .header("Authorization", format!("DeepL-Auth-Key {}", api_key))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("DeepL bağlantı hatası: {}", e))?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("DeepL HTTP {}: {}", code, err_txt));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("DeepL JSON hatası: {}", e))?;

    let first = body
        .get("translations")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .ok_or_else(|| "DeepL boş çeviri döndürdü".to_string())?;

    let translated = first
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();

    let detected = first
        .get("detected_source_language")
        .and_then(|v| v.as_str())
        .unwrap_or(source_lang)
        .to_lowercase();

    Ok((translated, detected))
}

async fn translate_openai(
    client: &Client,
    settings: &AppSettings,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<(String, String), String> {
    let base_url = settings.openai_base_url.trim();
    if base_url.is_empty() {
        return Err("OpenAI / Özel API endpoint URL'si boş.".to_string());
    }
    let model = if settings.openai_model.trim().is_empty() {
        "gpt-4o-mini"
    } else {
        settings.openai_model.trim()
    };

    fn lang_label(code: &str) -> &str {
        match code.to_lowercase().as_str() {
            "tr" => "Turkish",
            "en" => "English",
            "de" => "German",
            "fr" => "French",
            "es" => "Spanish",
            "ja" => "Japanese",
            "ko" => "Korean",
            "ru" => "Russian",
            "ar" => "Arabic",
            "zh-cn" | "zh" => "Chinese (Simplified)",
            "it" => "Italian",
            "pt" => "Portuguese",
            _ => code,
        }
    }

    let sys_prompt = format!(
        "You are a fast, accurate translator. Translate the user's text into {}. Return ONLY the translated text without quotes, explanations, or markdown formatting.",
        lang_label(target_lang)
    );

    let payload = json!({
        "model": model,
        "temperature": 0.1,
        "messages": [
            { "role": "system", "content": sys_prompt },
            { "role": "user", "content": text }
        ]
    });

    let mut req_builder = client.post(base_url).json(&payload);
    if !settings.openai_api_key.trim().is_empty() {
        req_builder = req_builder.bearer_auth(settings.openai_api_key.trim());
    }

    let resp = req_builder
        .send()
        .await
        .map_err(|e| format!("OpenAI/API bağlantı hatası: {}", e))?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("API HTTP {}: {}", code, err_txt));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("API JSON hatası: {}", e))?;

    let translated = body
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| "API geçerli çeviri içeriği döndürmedi".to_string())?
        .trim()
        .to_string();

    let detected = if source_lang.eq_ignore_ascii_case("auto") {
        if looks_turkish(text) {
            "tr".to_string()
        } else {
            "auto".to_string()
        }
    } else {
        source_lang.to_string()
    };

    Ok((translated, detected))
}
