pub fn render_webdrop_html(device_name: &str) -> String {
    let safe_name = device_name
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");

    format!(
        r#"<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>StreamShare WebDrop — {safe_name}</title>
<style>
  :root {{
    --bg: #090C12; --surface: #111622; --card: #161D2C; --border: #232D42;
    --cyan: #00D4FF; --violet: #7C5CFF; --green: #10B981; --rose: #F43F5E;
    --text: #F1F5F9; --muted: #94A3B8;
  }}
  * {{ box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }}
  body {{ margin: 0; background: var(--bg); color: var(--text); min-height: 100vh; padding: 20px; }}
  .wrap {{ max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }}
  .card {{ background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 18px; }}
  .header {{ display: flex; justify-content: space-between; align-items: center; gap: 12px; }}
  .brand {{ display: flex; align-items: center; gap: 10px; }}
  .logo {{ width: 38px; height: 38px; border-radius: 12px; background: linear-gradient(135deg, var(--cyan), var(--violet)); display: grid; place-items: center; font-weight: 800; color: #090C12; }}
  h1 {{ margin: 0; font-size: 18px; }}
  .sub {{ margin: 2px 0 0; font-size: 12px; color: var(--muted); }}
  .badge {{ font-size: 11px; padding: 4px 10px; border-radius: 999px; background: rgba(16,185,129,0.15); color: var(--green); border: 1px solid rgba(16,185,129,0.35); }}
  .row {{ display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }}
  input[type=text], textarea {{
    background: var(--bg); color: var(--text); border: 1px solid var(--border);
    border-radius: 12px; padding: 10px 12px; font-size: 14px; outline: none; flex: 1;
  }}
  input:focus, textarea:focus {{ border-color: var(--cyan); }}
  button {{
    border: none; border-radius: 12px; padding: 10px 16px; font-weight: 600; cursor: pointer;
    background: linear-gradient(135deg, var(--cyan), var(--violet)); color: #090C12; font-size: 13px;
  }}
  button.sec {{ background: var(--card); color: var(--text); border: 1px solid var(--border); }}
  .drop {{
    border: 2px dashed var(--border); border-radius: 14px; padding: 28px; text-align: center;
    cursor: pointer; transition: border-color .2s;
  }}
  .drop:hover {{ border-color: var(--cyan); }}
  .bar {{ height: 8px; background: var(--bg); border-radius: 99px; overflow: hidden; margin-top: 10px; }}
  .bar > div {{ height: 100%; width: 0%; background: linear-gradient(90deg, var(--cyan), var(--violet)); transition: width .12s; }}
  .file-item {{ display: flex; justify-content: space-between; align-items: center; background: var(--card); padding: 10px 12px; border-radius: 10px; margin-top: 8px; font-size: 13px; }}
  .file-item a {{ color: var(--cyan); text-decoration: none; font-weight: 600; }}
  .status {{ font-size: 12px; color: var(--muted); margin-top: 8px; }}
</style>
</head>
<body>
<div class="wrap">
  <div class="card header">
    <div class="brand">
      <div class="logo">S</div>
      <div>
        <h1>StreamShare WebDrop</h1>
        <p class="sub">{safe_name} • Offline Local Wi-Fi</p>
      </div>
    </div>
    <div class="row">
      <span class="badge">100% Offline</span>
      <button class="sec" onclick="toggleLang()" id="langBtn">EN</button>
    </div>
  </div>

  <div class="card">
    <div class="row">
      <label for="pin" id="pinLbl" style="font-size:13px;color:var(--muted)">4-Digit PIN:</label>
      <input id="pin" type="text" maxlength="4" placeholder="0000" style="max-width:120px;text-align:center;letter-spacing:4px;font-family:monospace" />
      <button class="sec" onclick="loadFiles()" id="refreshBtn">Yenile</button>
    </div>
  </div>

  <div class="card">
    <h3 style="margin:0 0 12px;font-size:15px" id="uploadTitle">Dosya Gönder</h3>
    <div class="drop" onclick="document.getElementById('fileInput').click()">
      <input id="fileInput" type="file" multiple style="display:none" onchange="uploadFiles(this.files)" />
      <p style="margin:0;font-size:14px" id="dropHint">Dosya seçmek için dokunun veya sürükleyin</p>
    </div>
    <div class="bar"><div id="prog"></div></div>
    <div class="status" id="uploadStatus"></div>
  </div>

  <div class="card">
    <h3 style="margin:0 0 10px;font-size:15px" id="clipTitle">Anlık Metin / Link Gönder</h3>
    <div class="row">
      <input id="clipInput" type="text" placeholder="https://..." />
      <button onclick="sendClip()" id="clipBtn">Gönder</button>
    </div>
    <div class="status" id="clipStatus"></div>
  </div>

  <div class="card">
    <h3 style="margin:0 0 6px;font-size:15px" id="dlTitle">Paylaşılan Dosyalar</h3>
    <div id="fileList" class="status">...</div>
  </div>
</div>

<script>
const params = new URLSearchParams(location.search);
if (params.get('pin')) document.getElementById('pin').value = params.get('pin');

let lang = 'tr';
const i18n = {{
  tr: {{ pin:'4 Haneli PIN:', refresh:'Yenile', up:'Dosya Gönder', drop:'Dosya seçmek için dokunun veya sürükleyin', clip:'Anlık Metin / Link Gönder', send:'Gönder', dl:'Paylaşılan Dosyalar', empty:'Henüz paylaşılan dosya yok.', ok:'Tamamlandı!', err:'Hata: ', btn:'EN' }},
  en: {{ pin:'4-Digit PIN:', refresh:'Refresh', up:'Send Files', drop:'Tap or drop files here to stream', clip:'Send Instant Text / Link', send:'Send', dl:'Shared Files', empty:'No files shared yet.', ok:'Done!', err:'Error: ', btn:'TR' }}
}};
function applyLang() {{
  const t = i18n[lang];
  document.getElementById('pinLbl').textContent = t.pin;
  document.getElementById('refreshBtn').textContent = t.refresh;
  document.getElementById('uploadTitle').textContent = t.up;
  document.getElementById('dropHint').textContent = t.drop;
  document.getElementById('clipTitle').textContent = t.clip;
  document.getElementById('clipBtn').textContent = t.send;
  document.getElementById('dlTitle').textContent = t.dl;
  document.getElementById('langBtn').textContent = t.btn;
}}
function toggleLang() {{ lang = lang === 'tr' ? 'en' : 'tr'; applyLang(); loadFiles(); }}
applyLang();

function getPin() {{ return document.getElementById('pin').value.trim(); }}

async function loadFiles() {{
  const el = document.getElementById('fileList');
  try {{
    const res = await fetch('/webdrop/files?pin=' + encodeURIComponent(getPin()));
    if (!res.ok) {{ el.textContent = 'PIN?'; return; }}
    const files = await res.json();
    if (!files.length) {{ el.textContent = i18n[lang].empty; return; }}
    el.innerHTML = files.map(f =>
      `<div class="file-item"><span>${{f.name}}</span><a href="/webdrop/download/${{encodeURIComponent(f.id)}}?pin=${{encodeURIComponent(getPin())}}">Download</a></div>`
    ).join('');
  }} catch (e) {{ el.textContent = e.message; }}
}}

async function uploadFiles(files) {{
  const status = document.getElementById('uploadStatus');
  const prog = document.getElementById('prog');
  for (const file of files) {{
    status.textContent = file.name + '...';
    await new Promise((resolve) => {{
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/webdrop/upload?pin=' + encodeURIComponent(getPin()) + '&name=' + encodeURIComponent(file.name));
      xhr.setRequestHeader('X-StreamShare-Pin', getPin());
      xhr.setRequestHeader('X-StreamShare-File-Name', encodeURIComponent(file.name));
      xhr.setRequestHeader('X-StreamShare-File-Size', String(file.size));
      xhr.upload.onprogress = (e) => {{
        if (e.lengthComputable) {{
          const pct = ((e.loaded / e.total) * 100).toFixed(1);
          prog.style.width = pct + '%';
          status.textContent = file.name + ' (' + pct + '%)';
        }}
      }};
      xhr.onload = () => {{
        status.textContent = xhr.status === 200 ? (file.name + ' — ' + i18n[lang].ok) : (i18n[lang].err + xhr.status);
        resolve();
      }};
      xhr.onerror = () => {{ status.textContent = i18n[lang].err + 'network'; resolve(); }};
      xhr.send(file);
    }});
  }}
}}

async function sendClip() {{
  const input = document.getElementById('clipInput');
  const status = document.getElementById('clipStatus');
  if (!input.value.trim()) return;
  const res = await fetch('/clipboard', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json', 'X-StreamShare-Pin': getPin() }},
    body: JSON.stringify({{ sender_id: 'webdrop', sender_name: 'WebDrop Browser', text: input.value.trim() }})
  }});
  status.textContent = res.ok ? i18n[lang].ok : (i18n[lang].err + res.status);
  if (res.ok) input.value = '';
}}

loadFiles();
</script>
</body>
</html>"#
    )
}
