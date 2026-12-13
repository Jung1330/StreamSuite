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
if ($serviceExe) {
    & $serviceExe --uninstall
} else {
    sc.exe stop StreamLimitPCService | Out-Null
    sc.exe delete StreamLimitPCService | Out-Null
}
Write-Host "StreamLimitPCService kaldirildi." -ForegroundColor Green
