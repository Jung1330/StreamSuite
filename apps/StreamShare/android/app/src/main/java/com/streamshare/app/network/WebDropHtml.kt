package com.streamshare.app.network

object WebDropHtml {
    fun render(deviceName: String): String {
        val safeName = deviceName
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")

        return """
<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>StreamShare WebDrop — $safeName</title>
<style>
  :root {
    --bg:#090C12; --surface:#111622; --card:#161D2C; --border:#232D42;
    --cyan:#00D4FF; --violet:#7C5CFF; --green:#10B981; --text:#F1F5F9; --muted:#94A3B8;
  }
  * { box-sizing:border-box; font-family:system-ui,-apple-system,sans-serif; }
  body { margin:0; background:var(--bg); color:var(--text); min-height:100vh; padding:18px; }
  .wrap { max-width:680px; margin:0 auto; display:flex; flex-direction:column; gap:14px; }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:16px; }
  .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .header { display:flex; justify-content:space-between; align-items:center; }
  .logo { width:36px; height:36px; border-radius:10px; background:linear-gradient(135deg,var(--cyan),var(--violet)); display:grid; place-items:center; font-weight:800; color:#090C12; }
  input { background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:10px; padding:10px 12px; font-size:14px; flex:1; outline:none; }
  button { border:none; border-radius:10px; padding:10px 14px; font-weight:600; cursor:pointer; background:linear-gradient(135deg,var(--cyan),var(--violet)); color:#090C12; }
  button.sec { background:var(--card); color:var(--text); border:1px solid var(--border); }
  .drop { border:2px dashed var(--border); border-radius:12px; padding:24px; text-align:center; cursor:pointer; }
  .bar { height:8px; background:var(--bg); border-radius:99px; overflow:hidden; margin-top:10px; }
  .bar > div { height:100%; width:0%; background:linear-gradient(90deg,var(--cyan),var(--violet)); transition:width .12s; }
  .file-item { display:flex; justify-content:space-between; align-items:center; background:var(--card); padding:10px 12px; border-radius:10px; margin-top:8px; font-size:13px; }
  .file-item a { color:var(--cyan); text-decoration:none; font-weight:600; }
  .status { font-size:12px; color:var(--muted); margin-top:8px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card header">
    <div class="row">
      <div class="logo">S</div>
      <div>
        <div style="font-weight:700">StreamShare WebDrop</div>
        <div style="font-size:12px;color:var(--muted)">$safeName • Offline Local Wi-Fi</div>
      </div>
    </div>
    <button class="sec" onclick="toggleLang()" id="langBtn">EN</button>
  </div>
  <div class="card row">
    <span style="font-size:13px;color:var(--muted)" id="pinLbl">4 Haneli PIN:</span>
    <input id="pin" maxlength="4" placeholder="0000" style="max-width:110px;text-align:center;letter-spacing:4px;font-family:monospace" />
    <button class="sec" onclick="loadFiles()" id="refreshBtn">Yenile</button>
  </div>
  <div class="card">
    <div style="font-weight:600;margin-bottom:10px" id="upTitle">Dosya Gönder</div>
    <div class="drop" onclick="document.getElementById('fi').click()">
      <input id="fi" type="file" multiple style="display:none" onchange="uploadFiles(this.files)" />
      <span id="dropHint">Dosya seçmek için dokunun</span>
    </div>
    <div class="bar"><div id="prog"></div></div>
    <div class="status" id="upStatus"></div>
  </div>
  <div class="card">
    <div style="font-weight:600;margin-bottom:10px" id="clipTitle">Anlık Metin / Link</div>
    <div class="row">
      <input id="clipInput" placeholder="https://..." />
      <button onclick="sendClip()" id="clipBtn">Gönder</button>
    </div>
    <div class="status" id="clipStatus"></div>
  </div>
  <div class="card">
    <div style="font-weight:600;margin-bottom:6px" id="dlTitle">Paylaşılan Dosyalar</div>
    <div id="fileList" class="status">...</div>
  </div>
</div>
<script>
const p = new URLSearchParams(location.search);
if (p.get('pin')) document.getElementById('pin').value = p.get('pin');
let lang = 'tr';
const L = {
  tr:{pin:'4 Haneli PIN:',ref:'Yenile',up:'Dosya Gönder',drop:'Dosya seçmek için dokunun',clip:'Anlık Metin / Link',send:'Gönder',dl:'Paylaşılan Dosyalar',empty:'Paylaşılan dosya yok.',ok:'Tamamlandı!',err:'Hata: ',btn:'EN'},
  en:{pin:'4-Digit PIN:',ref:'Refresh',up:'Send Files',drop:'Tap to choose files',clip:'Instant Text / Link',send:'Send',dl:'Shared Files',empty:'No files shared yet.',ok:'Done!',err:'Error: ',btn:'TR'}
};
function apply(){const t=L[lang];pinLbl.textContent=t.pin;refreshBtn.textContent=t.ref;upTitle.textContent=t.up;dropHint.textContent=t.drop;clipTitle.textContent=t.clip;clipBtn.textContent=t.send;dlTitle.textContent=t.dl;langBtn.textContent=t.btn;}
function toggleLang(){lang=lang==='tr'?'en':'tr';apply();loadFiles();}
apply();
function getPin(){return document.getElementById('pin').value.trim();}
async function loadFiles(){
  try{
    const r = await fetch('/webdrop/files?pin='+encodeURIComponent(getPin()));
    if(!r.ok){fileList.textContent='PIN?';return;}
    const list = await r.json();
    if(!list.length){fileList.textContent=L[lang].empty;return;}
    fileList.innerHTML = list.map(f=>`<div class="file-item"><span>${'$'}{f.name}</span><a href="/webdrop/download/${'$'}{encodeURIComponent(f.id)}?pin=${'$'}{encodeURIComponent(getPin())}">Download</a></div>`).join('');
  }catch(e){fileList.textContent=e.message;}
}
async function uploadFiles(files){
  for(const f of files){
    upStatus.textContent=f.name+'...';
    await new Promise(res=>{
      const x=new XMLHttpRequest();
      x.open('POST','/webdrop/upload?pin='+encodeURIComponent(getPin())+'&name='+encodeURIComponent(f.name));
      x.setRequestHeader('X-StreamShare-Pin',getPin());
      x.setRequestHeader('X-StreamShare-File-Name',encodeURIComponent(f.name));
      x.setRequestHeader('X-StreamShare-File-Size',String(f.size));
      x.upload.onprogress=e=>{if(e.lengthComputable){const pct=(e.loaded/e.total*100).toFixed(1);prog.style.width=pct+'%';upStatus.textContent=f.name+' ('+pct+'%)';}};
      x.onload=()=>{upStatus.textContent=x.status===200?f.name+' — '+L[lang].ok:L[lang].err+x.status;res();};
      x.onerror=()=>{upStatus.textContent=L[lang].err+'network';res();};
      x.send(f);
    });
  }
}
async function sendClip(){
  if(!clipInput.value.trim())return;
  const r=await fetch('/clipboard',{method:'POST',headers:{'Content-Type':'application/json','X-StreamShare-Pin':getPin()},body:JSON.stringify({sender_id:'webdrop',sender_name:'WebDrop Browser',text:clipInput.value.trim()})});
  clipStatus.textContent=r.ok?L[lang].ok:L[lang].err+r.status;
  if(r.ok)clipInput.value='';
}
loadFiles();
</script>
</body>
</html>
        """.trimIndent()
    }
}
