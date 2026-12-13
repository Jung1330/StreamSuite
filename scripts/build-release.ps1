$ErrorActionPreference = "Stop"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

Write-Host "[1/2] StreamLimitPC workspace release derleniyor..." -ForegroundColor Cyan
cargo build --release --workspace

$distDir = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

Copy-Item (Join-Path $root "target\release\streamlimit-service.exe") (Join-Path $distDir "streamlimit-service.exe") -Force
Copy-Item (Join-Path $root "target\release\streamlimit-ui.exe") (Join-Path $distDir "streamlimit-ui.exe") -Force

Write-Host "[2/2] Tamamlandi! Ciktilar: $distDir" -ForegroundColor Green
Get-ChildItem $distDir | Format-Table Name, Length, LastWriteTime

Pop-Location
