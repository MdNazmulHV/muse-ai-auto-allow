@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
set "EXT_DIR=%~dp0"
if "%EXT_DIR:~-1%"=="\" set "EXT_DIR=%EXT_DIR:~0,-1%"

echo ========================================================
echo  Muse AI Auto Allow - 1-Click Self-Updater Setup (Windows)
echo ========================================================
echo Extension Folder: %EXT_DIR%
echo.

set "EXT_ID="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command ^
  "$target = (Resolve-Path '%EXT_DIR%').Path.ToLower();" ^
  "$paths = @(" ^
  "  \"$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data\Default\Secure Preferences\"," ^
  "  \"$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data\Default\Preferences\"," ^
  "  \"$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Secure Preferences\"," ^
  "  \"$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Preferences\"" ^
  ");" ^
  "foreach ($p in $paths) {" ^
  "  if (Test-Path $p) {" ^
  "    try {" ^
  "      $json = Get-Content $p -Raw | ConvertFrom-Json;" ^
  "      $settings = $json.extensions.settings;" ^
  "      if ($settings) {" ^
  "        foreach ($prop in $settings.PSObject.Properties) {" ^
  "          $ep = $prop.Value.path;" ^
  "          if ($ep -and ($ep.ToLower().TrimEnd('\') -eq $target.TrimEnd('\'))) {" ^
  "            Write-Output $prop.Name; exit 0;" ^
  "          }" ^
  "        }" ^
  "      }" ^
  "    } catch {}" ^
  "  }" ^
  "}"`) do set "EXT_ID=%%I"

if "%EXT_ID%"=="" (
  echo Could not auto-detect Extension ID.
  echo Open the extension popup in Brave and click "Copy Extension ID", then paste below:
  set /p "EXT_ID=Paste Extension ID: "
) else (
  echo [OK] Auto-detected Extension ID: %EXT_ID%
)

if "%EXT_ID%"=="" (
  echo [ERROR] Extension ID is required. Exiting.
  pause
  exit /b 1
)

set "UPDATER_DIR=%EXT_DIR%\.updater"
if not exist "%UPDATER_DIR%" mkdir "%UPDATER_DIR%"

powershell -NoProfile -Command ^
  "$psCode = @'
param()
$ErrorActionPreference = 'Stop'
$extDir = Split-Path -Parent $PSScriptRoot

function Read-NativeMessage {
  $inStream = [Console]::OpenStandardInput()
  $lenBytes = New-Object byte[] 4
  $read = $inStream.Read($lenBytes, 0, 4)
  if ($read -lt 4) { return $null }
  $len = [BitConverter]::ToInt32($lenBytes, 0)
  $buf = New-Object byte[] $len
  $offset = 0
  while ($offset -lt $len) {
    $n = $inStream.Read($buf, $offset, $len - $offset)
    if ($n -le 0) { break }
    $offset += $n
  }
  $text = [System.Text.Encoding]::UTF8.GetString($buf, 0, $offset)
  return ($text | ConvertFrom-Json)
}

function Write-NativeMessage($obj) {
  $json = ($obj | ConvertTo-Json -Compress)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $lenBytes = [BitConverter]::GetBytes([int]$bytes.Length)
  $outStream = [Console]::OpenStandardOutput()
  $outStream.Write($lenBytes, 0, 4)
  $outStream.Write($bytes, 0, $bytes.Length)
  $outStream.Flush()
}

try {
  $msg = Read-NativeMessage
  if (-not $msg -or -not $msg.zipPath -or -not (Test-Path $msg.zipPath)) {
    Write-NativeMessage @{ ok = $false; error = 'ZIP file not found' }
    exit 0
  }

  $tmpDir = Join-Path $env:TEMP ('muse_auto_allow_' + [Guid]::NewGuid().ToString('N'))
  Expand-Archive -Path $msg.zipPath -DestinationPath $tmpDir -Force

  $inner = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1
  $srcDir = if ($inner) { $inner.FullName } else { $tmpDir }

  Get-ChildItem -Path $srcDir -Force | ForEach-Object {
    if ($_.Name -eq '.git' -or $_.Name -eq '.updater') { return }
    $dest = Join-Path $extDir $_.Name
    if ($_.PSIsContainer) {
      if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
      Copy-Item $_.FullName -Destination $dest -Recurse -Force
    } else {
      Copy-Item $_.FullName -Destination $dest -Force
    }
  }

  Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $msg.zipPath -Force -ErrorAction SilentlyContinue

  Write-NativeMessage @{ ok = $true }
} catch {
  Write-NativeMessage @{ ok = $false; error = $_.Exception.Message }
}
'@; Set-Content -Path '%UPDATER_DIR%\native-updater.ps1' -Value $psCode -Encoding UTF8"

(
  echo @echo off
  echo powershell -NoProfile -ExecutionPolicy Bypass -File "%%~dp0native-updater.ps1"
) > "%UPDATER_DIR%\native-updater.cmd"

powershell -NoProfile -Command ^
  "$manifest = @{" ^
  "  name = 'com.xirus.muse_auto_allow_updater';" ^
  "  description = 'Muse AI Auto Allow Self-Updater';" ^
  "  path = '%UPDATER_DIR%\native-updater.cmd';" ^
  "  type = 'stdio';" ^
  "  allowed_origins = @('chrome-extension://%EXT_ID%/')" ^
  "};" ^
  "$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path '%UPDATER_DIR%\com.xirus.muse_auto_allow_updater.json' -Encoding UTF8"

reg add "HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.xirus.muse_auto_allow_updater" /ve /t REG_SZ /d "%UPDATER_DIR%\com.xirus.muse_auto_allow_updater.json" /f >nul
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.xirus.muse_auto_allow_updater" /ve /t REG_SZ /d "%UPDATER_DIR%\com.xirus.muse_auto_allow_updater.json" /f >nul

echo.
echo [SUCCESS] 1-Click Self-Updater is now connected!
pause
