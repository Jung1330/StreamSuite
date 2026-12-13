$ErrorActionPreference = "Stop"

function Send-IpcCommand($jsonObj) {
    $client = New-Object System.IO.Pipes.NamedPipeClientStream(".", "StreamLimitPC", [System.IO.Pipes.PipeDirection]::InOut)
    $client.Connect(2500)
    $sw = New-Object System.IO.StreamWriter($client)
    $sr = New-Object System.IO.StreamReader($client)
    $sw.AutoFlush = $true
    $payload = ($jsonObj | ConvertTo-Json -Compress -Depth 6)
    $sw.WriteLine($payload)
    $line = $sr.ReadLine()
    $client.Dispose()
    return ($line | ConvertFrom-Json)
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   StreamLimitPC — Canli WFP Ag Izolasyon Testi" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$curlPath = "$env:SystemRoot\System32\curl.exe"
$agyMain = "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe"
$agyLs   = "$env:LOCALAPPDATA\Programs\antigravity\resources\bin\language_server.exe"

try {
    $st = Send-IpcCommand @{ cmd = "get_status" }
    Write-Host "[1/5] Servis baglantisi kuruldu (PID: $($st.data.service_pid), Mod: $($st.data.service_mode))" -ForegroundColor Gray
} catch {
    Write-Host "Servis calismiyor, yonetici olarak baslatiliyor..." -ForegroundColor Yellow
    $root = Split-Path -Parent $PSScriptRoot
    Start-Process -FilePath (Join-Path $root "dist\streamlimit-service.exe") -ArgumentList "--standalone" -Verb RunAs -WindowStyle Hidden
    Start-Sleep -Seconds 2
}

# Temporarily add curl.exe (test allowed app) + Antigravity (so IDE stays connected during test)
$null = Send-IpcCommand @{ cmd = "add_whitelist_app"; path = $curlPath; display_name = "cURL Test (Izinli)" }
if (Test-Path $agyMain) { $null = Send-IpcCommand @{ cmd = "add_whitelist_app"; path = $agyMain; display_name = "Antigravity IDE" } }
if (Test-Path $agyLs)   { $null = Send-IpcCommand @{ cmd = "add_whitelist_app"; path = $agyLs;   display_name = "Antigravity Language Server" } }

try {
    Write-Host "[2/5] WFP Izolasyon Modu aciliyor..." -ForegroundColor Cyan
    $enableResp = Send-IpcCommand @{ cmd = "enable_lockdown" }
    if ($enableResp.status -eq "error") {
        Write-Host "UYARI: $($enableResp.message)" -ForegroundColor Yellow
        Write-Host "Mevcut servis yonetici yetkisi olmadan acilmis. Yonetici olarak yeniden baslatiliyor..." -ForegroundColor Yellow
        $null = Send-IpcCommand @{ cmd = "shutdown_service" }
        Start-Sleep -Milliseconds 500
        $root = Split-Path -Parent $PSScriptRoot
        Start-Process -FilePath (Join-Path $root "dist\streamlimit-service.exe") -ArgumentList "--standalone" -Verb RunAs -WindowStyle Hidden
        Start-Sleep -Seconds 2
        $enableResp = Send-IpcCommand @{ cmd = "enable_lockdown" }
        if ($enableResp.status -eq "error") {
            throw $enableResp.message
        }
    }

    Write-Host "      -> Izolasyon AKTIF! ($($enableResp.data.active_filter_count) WFP kurali yuklendi)" -ForegroundColor Green

    Write-Host "`n[3/5] TEST A — IZINLI UYGULAMA (curl.exe -> https://1.1.1.1):" -ForegroundColor Cyan
    $oldEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $curlOut = & $curlPath -I -s --max-time 5 "https://1.1.1.1" 2>&1 | Out-String
    $firstHttp = ($curlOut -split "`r?`n" | Where-Object { $_ -match "^HTTP/" } | Select-Object -First 1)
    if ($firstHttp) {
        Write-Host "      -> BASARILI! Izinli curl.exe internete cikabildi ($($firstHttp.Trim()))." -ForegroundColor Green
    } else {
        Write-Host "      -> Beklenmeyen yanit: $curlOut" -ForegroundColor Yellow
    }

    Write-Host "`n[4/5] TEST B — IZINSIZ UYGULAMA (python.exe -> https://1.1.1.1):" -ForegroundColor Cyan
    $pyOut = & python -c "import urllib.request; urllib.request.urlopen('https://1.1.1.1', timeout=3); print('ALLOWED')" 2>&1 | Out-String
    $ErrorActionPreference = $oldEap
    if ($pyOut -notmatch "ALLOWED") {
        Write-Host "      -> BASARILI (ENGELLENDI)! Izinsiz python.exe baglantisi WFP tarafindan aninda kesildi!" -ForegroundColor Green
        $firstErr = ($pyOut -split "`r?`n" | Where-Object { $_ -match "Error|URLError|10013" } | Select-Object -Last 1)
        if ($firstErr) { Write-Host "      -> Cekirdek yaniti: $($firstErr.Trim())" -ForegroundColor DarkGray }
    } else {
        Write-Host "      -> HATA: Izinsiz uygulama engellenmedi!" -ForegroundColor Red
    }

    Start-Sleep -Milliseconds 1100
    $feed = Send-IpcCommand @{ cmd = "get_blocked_feed" }
    Write-Host "`n[5/5] WFP Canli Engelleme Kayitlari (Toplam Engellenen: $($feed.data.total_blocked)):" -ForegroundColor Cyan
    foreach ($s in ($feed.data.summaries | Select-Object -First 5)) {
        Write-Host "      - $($s.exe_name) -> $($s.last_remote) [$($s.count) kez engellendi]" -ForegroundColor Yellow
    }
} finally {
    Write-Host "`n[Temizlik] Izolasyon kapatiliyor ve test kaydi temizleniyor..." -ForegroundColor Gray
    try {
        $null = Send-IpcCommand @{ cmd = "disable_lockdown" }
        $null = Send-IpcCommand @{ cmd = "remove_whitelist_app"; path = $curlPath }
        Write-Host "      -> Izolasyon kapatildi, tum ag trafigi normale dondu." -ForegroundColor Green
    } catch {}
}
