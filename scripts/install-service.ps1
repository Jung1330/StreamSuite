$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "Yonetici yetkisi isteniyor..." -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit 0
}

$root = Split-Path -Parent $PSScriptRoot
$candidates = @(
    (Join-Path $root "dist\streamlimit-service.exe"),
    (Join-Path $root "target\release\streamlimit-service.exe"),
    (Join-Path $root "target\debug\streamlimit-service.exe")
)

$serviceExe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $serviceExe) {
    Write-Error "streamlimit-service.exe bulunamadi. Once scripts\build-release.ps1 veya cargo build calistirin."
    exit 1
}

Write-Host "Windows Servisi kuruluyor: $serviceExe" -ForegroundColor Cyan
& $serviceExe --install
Write-Host "Kurulum tamamlandi!" -ForegroundColor Green
