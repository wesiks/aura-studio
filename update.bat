@echo off
chcp 65001 >nul
setlocal EnableExtensions
set "TARGET_ROOT=%~1"
if "%TARGET_ROOT%"=="" set "TARGET_ROOT=%LOCALAPPDATA%\AuraStudio"
set "SELF_PATH=%~f0"
set "LOCAL_EXT=%~dp0extension"
set "LOCAL_THEME=%~dp0theme-matte-dark"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-Content -LiteralPath $env:SELF_PATH -Raw -Encoding UTF8; $m = '###AURA' + '_PS###'; $i = $c.IndexOf($m); & ([scriptblock]::Create($c.Substring($i + $m.Length)))"
if errorlevel 1 goto aura_fail
echo.
if /I not "%AURA_UPDATER_NO_PAUSE%"=="1" pause
exit /b 0
:aura_fail
echo.
echo Ошибка при обновлении Aura Studio.
if /I not "%AURA_UPDATER_NO_PAUSE%"=="1" pause
exit /b 1
###AURA_PS###
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$targetRoot = $env:TARGET_ROOT
$targetExt = Join-Path $targetRoot 'extension'
$targetTheme = Join-Path $targetRoot 'theme-matte-dark'
$targetBat = Join-Path $targetRoot 'update.bat'
$selfPath = $env:SELF_PATH
$localExt = $env:LOCAL_EXT
$localTheme = $env:LOCAL_THEME
$tmpDir = Join-Path $env:TEMP ('aura-studio-upd-' + $PID)
New-Item -ItemType Directory -Force -Path $targetRoot | Out-Null
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

function Swap-Directory([string]$src, [string]$dst) {
  $normSrc = [IO.Path]::GetFullPath($src).TrimEnd('\')
  $normDst = [IO.Path]::GetFullPath($dst).TrimEnd('\')
  if ($normSrc -eq $normDst) { return }
  $newDir = $dst + '.new'
  $bakDir = $dst + '.bak'
  if (Test-Path -LiteralPath $newDir) { Remove-Item -LiteralPath $newDir -Recurse -Force }
  if (Test-Path -LiteralPath $bakDir) { Remove-Item -LiteralPath $bakDir -Recurse -Force }
  Copy-Item -LiteralPath $src -Destination $newDir -Recurse -Force
  if (Test-Path -LiteralPath $dst) { Move-Item -LiteralPath $dst -Destination $bakDir -Force }
  try {
    Move-Item -LiteralPath $newDir -Destination $dst -Force
    if (Test-Path -LiteralPath $bakDir) { Remove-Item -LiteralPath $bakDir -Recurse -Force -ErrorAction SilentlyContinue }
  } catch {
    if ((-not (Test-Path -LiteralPath $dst)) -and (Test-Path -LiteralPath $bakDir)) { Move-Item -LiteralPath $bakDir -Destination $dst -Force }
    throw
  }
}

function Find-BrowserExtensionDirs {
  $found = New-Object System.Collections.Generic.List[string]
  $roots = @(
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'),
    (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data'),
    (Join-Path $env:LOCALAPPDATA 'Yandex\YandexBrowser\User Data')
  )
  foreach ($uRoot in $roots) {
    if (-not (Test-Path $uRoot)) { continue }
    $prefFiles = Get-ChildItem -Path $uRoot -Filter 'Preferences' -Recurse -Depth 2 -ErrorAction SilentlyContinue
    foreach ($pf in $prefFiles) {
      try {
        $json = Get-Content -LiteralPath $pf.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        $exts = $json.extensions.settings
        if (-not $exts) { continue }
        foreach ($prop in $exts.PSObject.Properties) {
          $entry = $prop.Value
          if (-not $entry -or -not $entry.path) { continue }
          $p = [string]$entry.path
          $name = if ($entry.manifest -and $entry.manifest.name) { [string]$entry.manifest.name } else { '' }
          $nt = if ($entry.manifest -and $entry.manifest.chrome_url_overrides -and $entry.manifest.chrome_url_overrides.newtab) { [string]$entry.manifest.chrome_url_overrides.newtab } else { '' }
          if (($name -like '*Aura Studio*' -and ($nt -eq 'newtab.html' -or -not $nt)) -and (Test-Path -LiteralPath (Join-Path $p 'manifest.json'))) {
            $norm = [IO.Path]::GetFullPath($p).TrimEnd('\')
            if (-not $found.Contains($norm)) { $found.Add($norm) }
          }
        }
      } catch {}
    }
  }
  return $found
}

try {
  $extSource = $null
  $themeSource = $null
  $versionLabel = 'local'
  try {
    Write-Host 'Проверка последнего релиза Aura Studio на GitHub...'
    $headers = @{ 'User-Agent' = 'AuraStudio-Updater'; 'Accept' = 'application/vnd.github+json' }
    $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/wesiks/aura-studio/releases/latest' -Headers $headers -TimeoutSec 15
    $versionLabel = [string]$rel.tag_name
    $extAsset = $rel.assets | Where-Object { $_.name -like 'aura-studio-extension-*.zip' } | Select-Object -First 1
    if (-not $extAsset) { throw 'В релизе не найден архив расширения.' }
    $dlUrl = [string]$extAsset.browser_download_url
    if ($dlUrl -notmatch '^https://(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)/') {
      throw 'Небезопасный URL загрузки.'
    }
    $extZip = Join-Path $tmpDir 'extension.zip'
    $extStage = Join-Path $tmpDir 'ext-stage'
    Write-Host ('Загрузка ' + $extAsset.name + '...')
    Invoke-WebRequest -Uri $dlUrl -OutFile $extZip -UseBasicParsing -TimeoutSec 60
    Expand-Archive -LiteralPath $extZip -DestinationPath $extStage -Force
    $candidateExt = Join-Path $extStage 'extension'
    if (-not (Test-Path -LiteralPath (Join-Path $candidateExt 'manifest.json'))) { $candidateExt = $extStage }
    if (-not (Test-Path -LiteralPath (Join-Path $candidateExt 'manifest.json'))) { throw 'В архиве отсутствует manifest.json.' }
    $null = Get-Content -LiteralPath (Join-Path $candidateExt 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $extSource = $candidateExt
    $themeAsset = $rel.assets | Where-Object { $_.name -like 'aura-studio-theme-matte-dark-*.zip' } | Select-Object -First 1
    if ($themeAsset) {
      $tUrl = [string]$themeAsset.browser_download_url
      if ($tUrl -match '^https://(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)/') {
        $tZip = Join-Path $tmpDir 'theme.zip'
        $tStage = Join-Path $tmpDir 'theme-stage'
        Invoke-WebRequest -Uri $tUrl -OutFile $tZip -UseBasicParsing -TimeoutSec 30
        Expand-Archive -LiteralPath $tZip -DestinationPath $tStage -Force
        $candidateTheme = Join-Path $tStage 'theme-matte-dark'
        if (Test-Path -LiteralPath (Join-Path $candidateTheme 'manifest.json')) { $themeSource = $candidateTheme }
      }
    }
  } catch {
    if (Test-Path -LiteralPath (Join-Path $localExt 'manifest.json')) {
      Write-Host ('Не удалось скачать с GitHub, используется локальная папка: ' + $localExt)
      $null = Get-Content -LiteralPath (Join-Path $localExt 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
      $extSource = $localExt
      if (Test-Path -LiteralPath (Join-Path $localTheme 'manifest.json')) { $themeSource = $localTheme }
    } else {
      throw
    }
  }

  $updatedDirs = New-Object System.Collections.Generic.List[string]
  if ($env:TARGET_ROOT -eq (Join-Path $env:LOCALAPPDATA 'AuraStudio')) {
    $detected = Find-BrowserExtensionDirs
    foreach ($d in $detected) {
      Swap-Directory $extSource $d
      $updatedDirs.Add($d)
    }
  }

  Swap-Directory $extSource $targetExt
  if (-not $updatedDirs.Contains(([IO.Path]::GetFullPath($targetExt).TrimEnd('\')))) {
    $updatedDirs.Add($targetExt)
  }
  if ($themeSource) { Swap-Directory $themeSource $targetTheme }

  if (Test-Path -LiteralPath $selfPath) {
    $normSelf = [IO.Path]::GetFullPath($selfPath)
    $normBat = [IO.Path]::GetFullPath($targetBat)
    if ($normSelf -ine $normBat) { Copy-Item -LiteralPath $selfPath -Destination $targetBat -Force }
  }

  Write-Host ''
  Write-Host ('Готово! Aura Studio (' + $versionLabel + ') обновлена в:')
  foreach ($u in $updatedDirs) { Write-Host ('  ' + $u) }
  Write-Host ''
  Write-Host 'Теперь откройте Настройки Aura Studio -> Обновления и нажмите «Применить (↻)»'
  Write-Host 'или нажмите значок ↻ в chrome://extensions.'
} finally {
  if (Test-Path -LiteralPath $tmpDir) { Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue }
}
