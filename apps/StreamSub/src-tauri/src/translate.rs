use reqwest::Client;
use serde_json::Value;

/// Translates text using the public Google Translate gtx endpoint (no API key required).
/// Falls back cleanly on error.
pub async fn translate_text(
    client: &Client,
    text: &str,
    source_lang: &str,
    target_lang: &str,
) -> Result<String, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }

    let sl = if source_lang.is_empty() || source_lang == "auto" {
        "auto"
    } else {
        source_lang
    };
    let tl = if target_lang.is_empty() {
        "tr"
    } else {
        target_lang
    };

    if sl == tl {
        return Ok(trimmed.to_string());
    }

    let resp = client
        .get("https://translate.googleapis.com/translate_a/single")
        .query(&[
            ("client", "gtx"),
            ("sl", sl),
            ("tl", tl),
            ("dt", "t"),
            ("q", trimmed),
        ])
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| format!("Translation network error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Translation HTTP {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Translation JSON parse error: {e}"))?;

    let mut out = String::new();
    if let Some(sentences) = json.get(0).and_then(|v| v.as_array()) {
        for seg in sentences {
            if let Some(part) = seg.get(0).and_then(|v| v.as_str()) {
                out.push_str(part);
            }
        }
    }

    let result = out.trim().to_string();
    if result.is_empty() {
        Err("Empty translation response".to_string())
    } else {
        Ok(result)
    }
}
