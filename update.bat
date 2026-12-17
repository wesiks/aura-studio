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
  if (Test-Path $newDir) { Remove-Item -Path $newDir -Recurse -Force }
  if (Test-Path $bakDir) { Remove-Item -Path $bakDir -Recurse -Force }
  Copy-Item -Path $src -Destination $newDir -Recurse -Force
  if (Test-Path $dst) { Move-Item -Path $dst -Destination $bakDir -Force }
  try {
    Move-Item -Path $newDir -Destination $dst -Force
    if (Test-Path $bakDir) { Remove-Item -Path $bakDir -Recurse -Force -ErrorAction SilentlyContinue }
  } catch {
    if ((-not (Test-Path $dst)) -and (Test-Path $bakDir)) { Move-Item -Path $bakDir -Destination $dst -Force }
    throw
  }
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
    Expand-Archive -Path $extZip -DestinationPath $extStage -Force
    $candidateExt = Join-Path $extStage 'extension'
    if (-not (Test-Path (Join-Path $candidateExt 'manifest.json'))) { $candidateExt = $extStage }
    if (-not (Test-Path (Join-Path $candidateExt 'manifest.json'))) { throw 'В архиве отсутствует manifest.json.' }
    $null = Get-Content (Join-Path $candidateExt 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $extSource = $candidateExt
    $themeAsset = $rel.assets | Where-Object { $_.name -like 'aura-studio-theme-matte-dark-*.zip' } | Select-Object -First 1
    if ($themeAsset) {
      $tUrl = [string]$themeAsset.browser_download_url
      if ($tUrl -match '^https://(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)/') {
        $tZip = Join-Path $tmpDir 'theme.zip'
        $tStage = Join-Path $tmpDir 'theme-stage'
        Invoke-WebRequest -Uri $tUrl -OutFile $tZip -UseBasicParsing -TimeoutSec 30
        Expand-Archive -Path $tZip -DestinationPath $tStage -Force
        $candidateTheme = Join-Path $tStage 'theme-matte-dark'
        if (Test-Path (Join-Path $candidateTheme 'manifest.json')) { $themeSource = $candidateTheme }
      }
    }
  } catch {
    if (Test-Path (Join-Path $localExt 'manifest.json')) {
      Write-Host ('Не удалось скачать с GitHub, используется локальная папка: ' + $localExt)
      $null = Get-Content (Join-Path $localExt 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
      $extSource = $localExt
      if (Test-Path (Join-Path $localTheme 'manifest.json')) { $themeSource = $localTheme }
    } else {
      throw
    }
  }

  Swap-Directory $extSource $targetExt
  if ($themeSource) { Swap-Directory $themeSource $targetTheme }

  if (Test-Path $selfPath) {
    $normSelf = [IO.Path]::GetFullPath($selfPath)
    $normBat = [IO.Path]::GetFullPath($targetBat)
    if ($normSelf -ine $normBat) { Copy-Item -Path $selfPath -Destination $targetBat -Force }
  }

  Write-Host ''
  Write-Host ('Готово! Aura Studio (' + $versionLabel + ') обновлена в папке:')
  Write-Host ('  ' + $targetExt)
  Write-Host ''
  Write-Host 'Если расширение уже было загружено из этой папки:'
  Write-Host '  откройте chrome://extensions и нажмите значок обновления на карточке Aura Studio.'
  Write-Host 'Если ставите впервые:'
  Write-Host '  включите Режим разработчика -> Загрузить распакованное расширение -> выберите папку выше.'
} finally {
  if (Test-Path $tmpDir) { Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue }
}
