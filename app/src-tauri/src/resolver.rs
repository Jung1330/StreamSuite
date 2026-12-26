use reqwest::Client;
use std::time::Duration;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::mpsc;
use url::Url;
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct ResolvedUrl {
    pub url: String,
    pub filename: Option<String>,
    pub referer: Option<String>,
    pub cookie: Option<String>,
}

// ---------------------------------------------------------------------------
// fuckingfast.co
//
// The file page is protected by Cloudflare Turnstile and uses an HTMX button
// (`hx-post="/f/<id>/go"`). The POST response carries the real CDN URL in the
// `HX-Redirect` response header. The challenge cannot be solved with reqwest's
// TLS fingerprint, so a hidden Tauri WebView2 window (the same engine as Edge)
// is used to obtain a clearance cookie and perform the same-origin POST.
// ---------------------------------------------------------------------------

fn is_fuckingfast_host(host: &str) -> bool {
    matches!(
        host,
        "fuckingfast.co"
            | "www.fuckingfast.co"
            | "fuckingfast.net"
            | "www.fuckingfast.net"
    )
}

/// Returns the file id for a fuckingfast *file page* URL.
/// Direct `dl.fuckingfast.co/dl/...` URLs return `None` (they need no resolving).
pub fn fuckingfast_file_id(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    if !is_fuckingfast_host(&host) {
        return None;
    }

    let segs: Vec<&str> = parsed
        .path_segments()?
        .filter(|s| !s.is_empty())
        .collect();
    let id = match segs.as_slice() {
        [id] => *id,
        ["f", id, ..] => *id,
        _ => return None,
    };
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return None;
    }
    Some(id.to_string())
}

fn is_fuckingfast_direct(raw_url: &str) -> bool {
    Url::parse(raw_url)
        .map(|u| {
            u.host_str()
                .map(|h| {
                    h.eq_ignore_ascii_case("dl.fuckingfast.co")
                        || h.eq_ignore_ascii_case("dl.fuckingfast.net")
                })
                .unwrap_or(false)
                && u.path().starts_with("/dl/")
        })
        .unwrap_or(false)
}

const FF_INIT_SCRIPT: &str = r#"
(() => {
  try {
    if (window.top !== window) return;
    const PREFIX = "__SDFF_PREFIX__";
    if (window.__sdFFStarted) return;
    window.__sdFFStarted = true;
    window.open = () => null;

    let finished = false;
    const finish = (s) => {
      if (finished) return;
      finished = true;
      try { document.title = PREFIX + s; } catch (e) {}
    };

    const started = Date.now();
    const begin = async () => {
      const btn = document.querySelector('a.gay-button[hx-post], .gay-button[hx-post], [hx-post]');
      if (!btn) {
        const bodyText = (document.body && document.body.innerText) || '';
        if (bodyText.includes('File Not Found Or Deleted') || document.title === 'Not Found') {
          finish('ERR:file not found or deleted');
          return;
        }
        if (Date.now() - started < 55000) setTimeout(begin, 500);
        else finish('ERR:timeout waiting for Cloudflare');
        return;
      }

      const endpoint = btn.getAttribute('hx-post');
      if (!endpoint) { finish('ERR:missing hx-post endpoint'); return; }

      try {
        const r = await fetch(endpoint, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'HX-Request': 'true',
            'HX-Current-URL': location.href,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: ''
        });
        const h = r.headers.get('hx-redirect') || r.headers.get('HX-Redirect') ||
                  r.headers.get('location') || r.headers.get('Location');
        if (h) { finish('DL:' + h); return; }

        // Site changed its flow: fall back to the two-click HTMX button.
        // First click satisfies the "seen" logic, second one triggers HX-Redirect.
        try { btn.click(); } catch (e) {}
        setTimeout(() => { try { btn.click(); } catch (e) {} }, 1500);
      } catch (e) {
        finish('ERR:fetch failed: ' + String(e).slice(0, 150));
      }
    };

    setTimeout(() => finish('ERR:timeout'), 58000);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', begin, { once: true });
    } else {
      begin();
    }
  } catch (e) {}
})();
"#;

enum FfSignal {
    Url(String),
    Error(String),
}

/// Serializes hidden-WebView resolutions so batch jobs do not fight over the
/// same WebView2 profile / Cloudflare session.
static FF_RESOLVE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Resolves a fuckingfast.co file page into its direct, time-limited CDN URL.
pub async fn resolve_fuckingfast(app: &AppHandle, raw_url: &str) -> Result<ResolvedUrl, String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("invalid URL: {}", e))?;
    let id = fuckingfast_file_id(raw_url).ok_or_else(|| "not a fuckingfast file page".to_string())?;
    let _guard = FF_RESOLVE_LOCK.lock().await;

    let host = parsed
        .host_str()
        .ok_or_else(|| "missing host".to_string())?
        .trim_start_matches("www.")
        .to_string();
    let page_url = Url::parse(&format!("https://{}/{}", host, id))
        .map_err(|e| format!("invalid fuckingfast page URL: {}", e))?;

    let nonce = Uuid::new_v4().simple().to_string();
    let prefix = format!("SDFF{}:", &nonce[..12]);
    let init_script = FF_INIT_SCRIPT.replace("__SDFF_PREFIX__", &prefix);

    let (tx, mut rx) = mpsc::unbounded_channel::<FfSignal>();

    let data_dir = dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("StreamDownloader")
        .join("ff-resolver-profile");
    let _ = std::fs::create_dir_all(&data_dir);

    let label = format!("ffres-{}", &nonce[..12]);
    let tx_title = tx.clone();
    let title_prefix = prefix.clone();
    let tx_nav = tx.clone();

    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(page_url.clone()))
        .title("StreamDownloader Resolver")
        .visible(false)
        .skip_taskbar(true)
        .focused(false)
        .data_directory(data_dir)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .initialization_script(init_script)
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .on_document_title_changed(move |_window, title| {
            if let Some(rest) = title.strip_prefix(&title_prefix) {
                if let Some(url) = rest.strip_prefix("DL:") {
                    let _ = tx_title.send(FfSignal::Url(url.trim().to_string()));
                } else if let Some(err) = rest.strip_prefix("ERR:") {
                    let _ = tx_title.send(FfSignal::Error(err.trim().to_string()));
                }
            }
        })
        .on_navigation(move |url| {
            if is_fuckingfast_direct(url.as_str()) {
                let _ = tx_nav.send(FfSignal::Url(url.to_string()));
                false
            } else {
                true
            }
        })
        .build()
        .map_err(|e| format!("could not create hidden WebView: {}", e))?;

    let wait = async {
        loop {
            match rx.recv().await {
                Some(FfSignal::Url(url)) => break Ok(url),
                Some(FfSignal::Error(err)) => break Err(err),
                None => break Err("resolver window closed".to_string()),
            }
        }
    };

    let result = tokio::time::timeout(Duration::from_secs(75), wait).await;
    let _ = window.destroy();

    let direct = match result {
        Ok(Ok(url)) => url,
        Ok(Err(err)) => return Err(format!("fuckingfast.co: {}", err)),
        Err(_) => return Err("fuckingfast.co: timed out while resolving link".to_string()),
    };

    if !is_fuckingfast_direct(&direct) {
        return Err("fuckingfast.co: unexpected download host returned".to_string());
    }

    Ok(ResolvedUrl {
        url: direct,
        filename: None,
        referer: Some(page_url.to_string()),
        cookie: None,
    })
}

/// Resolves well-known public file-hosting / sharing URLs into direct binary download URLs
/// when no CAPTCHA / anti-bot challenge is required.
pub async fn resolve_direct_url(client: &Client, raw_url: &str) -> ResolvedUrl {
    let Ok(parsed) = Url::parse(raw_url) else {
        return ResolvedUrl {
            url: raw_url.to_string(),
            filename: None,
            referer: None,
            cookie: None,
        };
    };

    let host = parsed
        .host_str()
        .unwrap_or("")
        .to_ascii_lowercase();
    let path = parsed.path();

    // 1) Pixeldrain: https://pixeldrain.com/u/<id> -> https://pixeldrain.com/api/file/<id>?download
    if host == "pixeldrain.com" || host.ends_with(".pixeldrain.com") {
        if let Some(id) = path.strip_prefix("/u/").map(|s| s.trim_matches('/')) {
            if !id.is_empty() && !id.contains('/') {
                return ResolvedUrl {
                    url: format!("https://pixeldrain.com/api/file/{}?download", id),
                    filename: None,
                    referer: Some(raw_url.to_string()),
                    cookie: None,
                };
            }
        }
    }

    // 2) Google Drive share link -> direct download endpoint
    if host == "drive.google.com" {
        // /file/d/<ID>/view
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 3 && segs[0] == "file" && segs[1] == "d" {
            let id = segs[2];
            return ResolvedUrl {
                url: format!("https://drive.google.com/uc?export=download&id={}", id),
                filename: None,
                referer: Some(raw_url.to_string()),
                cookie: None,
            };
        }
    }

    // 3) Dropbox share link -> force dl=1
    if host == "www.dropbox.com" || host == "dropbox.com" {
        let mut next = parsed.clone();
        let pairs: Vec<(String, String)> = next
            .query_pairs()
            .filter(|(k, _)| k != "dl")
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        next.query_pairs_mut().clear().extend_pairs(pairs).append_pair("dl", "1");
        return ResolvedUrl {
            url: next.to_string(),
            filename: None,
            referer: Some(raw_url.to_string()),
            cookie: None,
        };
    }

    // 4) GitHub blob URL -> raw.githubusercontent.com
    if host == "github.com" {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 5 && segs[2] == "blob" {
            let owner = segs[0];
            let repo = segs[1];
            let rest = segs[3..].join("/");
            return ResolvedUrl {
                url: format!("https://raw.githubusercontent.com/{}/{}/{}", owner, repo, rest),
                filename: segs.last().map(|s| s.to_string()),
                referer: Some(raw_url.to_string()),
                cookie: None,
            };
        }
    }

    // 5) MediaFire public file page -> extract direct download link if present (no CAPTCHA bypass)
    if host == "www.mediafire.com" || host == "mediafire.com" {
        if path.starts_with("/file/") || path.starts_with("/download/") {
            if let Ok(resp) = client
                .get(raw_url)
                .header(
                    reqwest::header::USER_AGENT,
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
                )
                .send()
                .await
            {
                if let Ok(html) = resp.text().await {
                    if let Some(direct) = extract_mediafire_direct(&html) {
                        return ResolvedUrl {
                            url: direct,
                            filename: None,
                            referer: Some(raw_url.to_string()),
                            cookie: None,
                        };
                    }
                }
            }
        }
    }

    // 6) Gofile public folder/file page via Gofile public API
    if host == "gofile.io" || host.ends_with(".gofile.io") {
        if let Some(content_id) = path.strip_prefix("/d/").map(|s| s.trim_matches('/')) {
            if !content_id.is_empty() && !content_id.contains('/') {
                if let Some(resolved) = resolve_gofile(client, content_id, raw_url).await {
                    return resolved;
                }
            }
        }
    }

    // 7) Hugging Face blob URL -> direct /resolve/ download URL
    if host == "huggingface.co" || host == "www.huggingface.co" {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if let Some(blob_idx) = segs.iter().position(|&s| s == "blob") {
            if blob_idx >= 2 && segs.len() > blob_idx + 2 {
                let mut new_segs = segs.clone();
                new_segs[blob_idx] = "resolve";
                let direct = format!("https://huggingface.co/{}?download=true", new_segs.join("/"));
                return ResolvedUrl {
                    url: direct,
                    filename: segs.last().map(|s| s.to_string()),
                    referer: Some(raw_url.to_string()),
                    cookie: None,
                };
            }
        }
    }

    // 8) Archive.org item page (/details/<id>) -> primary file via official public metadata API
    if host == "archive.org" || host == "www.archive.org" {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 2 && segs[0] == "details" {
            let identifier = segs[1];
            if !identifier.is_empty() {
                if let Some(resolved) = resolve_archive_org(client, identifier, raw_url).await {
                    return resolved;
                }
            }
        }
    }

    // 9) SourceForge project file page -> direct downloads.sourceforge.net mirror endpoint
    if host == "sourceforge.net" || host == "www.sourceforge.net" {
        let mut segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 4 && segs[0] == "projects" && segs[2] == "files" {
            let had_download_suffix = segs.last() == Some(&"download");
            if had_download_suffix {
                segs.pop();
            }
            if segs.len() >= 4 {
                let project = segs[1];
                let file_segs = &segs[3..];
                let last_seg = *file_segs.last().unwrap_or(&"");
                // Only rewrite if URL explicitly ended with /download or points to a file with extension
                if had_download_suffix || last_seg.contains('.') {
                    let direct = format!(
                        "https://downloads.sourceforge.net/project/{}/{}",
                        project,
                        file_segs.join("/")
                    );
                    return ResolvedUrl {
                        url: direct,
                        filename: if last_seg.is_empty() {
                            None
                        } else {
                            Some(last_seg.to_string())
                        },
                        referer: Some(raw_url.to_string()),
                        cookie: None,
                    };
                }
            }
        }
    }

    ResolvedUrl {
        url: raw_url.to_string(),
        filename: None,
        referer: None,
        cookie: None,
    }
}

fn extract_mediafire_direct(html: &str) -> Option<String> {
    // Look for id="downloadButton" href="https://download..."
    let marker = "id=\"downloadButton\"";
    let pos = html.find(marker)?;
    let window_start = pos.saturating_sub(200);
    let window_end = (pos + 400).min(html.len());
    let slice = &html[window_start..window_end];

    let href_marker = "href=\"";
    let hpos = slice.find(href_marker)?;
    let after = &slice[hpos + href_marker.len()..];
    let end = after.find('"')?;
    let candidate = &after[..end];
    if candidate.starts_with("http://") || candidate.starts_with("https://") {
        Some(candidate.to_string())
    } else {
        None
    }
}

async fn resolve_gofile(client: &Client, content_id: &str, raw_url: &str) -> Option<ResolvedUrl> {
    // Create temporary guest account token via Gofile public API
    let acc_resp = client
        .post("https://api.gofile.io/accounts")
        .send()
        .await
        .ok()?;
    let acc_text = acc_resp.text().await.ok()?;
    let acc_json: serde_json::Value = serde_json::from_str(&acc_text).ok()?;
    let token = acc_json.pointer("/data/token")?.as_str()?;

    let content_url = format!("https://api.gofile.io/contents/{}?wt=4fd6sg89d7s6", content_id);
    let c_resp = client
        .get(&content_url)
        .header(reqwest::header::AUTHORIZATION, format!("Bearer {}", token))
        .send()
        .await
        .ok()?;
    let c_text = c_resp.text().await.ok()?;
    let c_json: serde_json::Value = serde_json::from_str(&c_text).ok()?;
    let children = c_json.pointer("/data/children")?.as_object()?;

    for (_k, item) in children {
        if item.get("type").and_then(|v| v.as_str()) == Some("file") {
            if let Some(link) = item.get("link").and_then(|v| v.as_str()) {
                let name = item.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
                return Some(ResolvedUrl {
                    url: link.to_string(),
                    filename: name,
                    referer: Some(raw_url.to_string()),
                    cookie: Some(format!("accountToken={}", token)),
                });
            }
        }
    }
    None
}

async fn resolve_archive_org(
    client: &Client,
    identifier: &str,
    raw_url: &str,
) -> Option<ResolvedUrl> {
    let meta_url = format!("https://archive.org/metadata/{}", identifier);
    let resp = client
        .get(&meta_url)
        .header(
            reqwest::header::USER_AGENT,
            "StreamDownloader/1.0 (+https://archive.org)",
        )
        .send()
        .await
        .ok()?;
    let text = resp.text().await.ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    let files = json.get("files")?.as_array()?;

    let mut best_name: Option<String> = None;
    let mut best_size: u64 = 0;

    for f in files {
        let Some(name) = f.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let source = f.get("source").and_then(|v| v.as_str()).unwrap_or("");
        if source != "original" {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if lower.starts_with("__ia_thumb")
            || lower.ends_with("_meta.xml")
            || lower.ends_with("_files.xml")
            || lower.ends_with("_meta.sqlite")
            || lower.ends_with("_archive.torrent")
            || lower.ends_with(".xml")
            || lower.ends_with(".sqlite")
            || lower.ends_with(".torrent")
        {
            continue;
        }
        let size: u64 = f
            .get("size")
            .and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
            })
            .unwrap_or(0);
        if size >= best_size {
            best_size = size;
            best_name = Some(name.to_string());
        }
    }

    let chosen = best_name?;
    let mut dl_url = Url::parse(&format!("https://archive.org/download/{}/", identifier)).ok()?;
    {
        let mut segs = dl_url.path_segments_mut().ok()?;
        for part in chosen.split('/') {
            if !part.is_empty() {
                segs.push(part);
            }
        }
    }
    let basename = chosen
        .rsplit('/')
        .next()
        .unwrap_or(&chosen)
        .to_string();

    Some(ResolvedUrl {
        url: dl_url.to_string(),
        filename: Some(basename),
        referer: Some(raw_url.to_string()),
        cookie: None,
    })
}

/// Returns true if a response looks like an HTML webpage rather than a downloadable binary file.
pub fn is_unexpected_html(content_type: Option<&str>, filename: &str) -> bool {
    let Some(ct) = content_type else {
        return false;
    };
    let ct_lower = ct.to_ascii_lowercase();
    if !ct_lower.contains("text/html") && !ct_lower.contains("application/xhtml") {
        return false;
    }
    let name_lower = filename.to_ascii_lowercase();
    // Allow if the user explicitly requested an .html / .htm file
    !(name_lower.ends_with(".html") || name_lower.ends_with(".htm"))
}
