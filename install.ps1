# Shocker Chess installer for Windows (PowerShell).
# Usage:  powershell -ExecutionPolicy Bypass -File install.ps1   [-Uninstall]
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$AppDir = Join-Path $env:LOCALAPPDATA 'ShockerChess'
$StartMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Shocker Chess.lnk'
$Desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Shocker Chess.lnk'

if ($Uninstall) {
  Remove-Item -Recurse -Force $AppDir -ErrorAction SilentlyContinue
  Remove-Item -Force $StartMenu, $Desktop -ErrorAction SilentlyContinue
  Write-Host "Shocker Chess removed. Your games are still in $env:USERPROFILE\.shocker-chess"
  exit 0
}

$py = $null
foreach ($c in @('py', 'python', 'python3')) {
  $cmd = Get-Command $c -ErrorAction SilentlyContinue
  if ($cmd) {
    $extra = @(); if ($c -eq "py") { $extra = @("-3") }
    & $cmd.Source @extra -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" 2>$null
    if ($LASTEXITCODE -eq 0) { $py = $cmd.Source; $pyArgs = ($extra -join ' '); break }
  }
}
if (-not $py) { Write-Error 'Shocker Chess needs Python 3.8+. Install it from https://www.python.org/downloads/ (tick "Add to PATH") and run this again.' }

Remove-Item -Recurse -Force $AppDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $AppDir | Out-Null
Copy-Item -Recurse (Join-Path $PSScriptRoot 'shocker_chess') $AppDir
$launcher = Join-Path $AppDir 'shocker-chess.cmd'
"@echo off`r`nset PYTHONPATH=$AppDir;%PYTHONPATH%`r`n`"$py`" $pyArgs -m shocker_chess %*`r`n" | Set-Content -Encoding ASCII $launcher

$ws = New-Object -ComObject WScript.Shell
foreach ($lnk in @($StartMenu, $Desktop)) {
  $s = $ws.CreateShortcut($lnk)
  $s.TargetPath = $launcher
  $s.WorkingDirectory = $AppDir
  $s.WindowStyle = 7
  $s.Description = 'Chess bot that learns your habits and coaches your mistakes'
  $s.Save()
}
Write-Host "Installed! Launch 'Shocker Chess' from the Start menu or desktop, or run: $launcher"
