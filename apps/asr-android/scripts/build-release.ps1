# Сборка релиза Наслух для Google Play.
#   .\scripts\build-release.ps1          — AAB для загрузки в Play Console
#   .\scripts\build-release.ps1 -Apk     — APK и установка на подключённый телефон
# Ключ подписи берётся из %USERPROFILE%\.gradle\gradle.properties (NASLUKH_UPLOAD_*).
param([switch]$Apk)
$ErrorActionPreference = "Stop"
$app = Split-Path -Parent $PSScriptRoot
Set-Location $app

$props = Join-Path $env:USERPROFILE ".gradle\gradle.properties"
$line = (Get-Content $props -ErrorAction SilentlyContinue) -match "^NASLUKH_UPLOAD_STORE_FILE="
if (-not $line) { throw "В $props нет NASLUKH_UPLOAD_STORE_FILE — релиз подпишется debug-ключом, Play его не примет." }
$jks = ($line[0] -split "=", 2)[1].Trim()
if ($jks -match "\\") { throw "В пути к ключу обратные слэши ($jks). Пишите через / , например D:/keys/naslukh-upload.jks" }
if (-not (Test-Path $jks)) { throw "Ключ не найден: $jks" }
Write-Host "Ключ: $jks"

npm install --no-audit --no-fund
if ($LASTEXITCODE) { throw "npm install упал" }

if ($Apk) {
  npx expo run:android --variant release
  exit $LASTEXITCODE
}

Push-Location android
try {
  .\gradlew.bat bundleRelease
  if ($LASTEXITCODE) { throw "gradlew bundleRelease упал" }
} finally { Pop-Location }

$aab = Join-Path $app "android\app\build\outputs\bundle\release\app-release.aab"
Write-Host ""
Write-Host "Готово: $aab ($([math]::Round((Get-Item $aab).Length / 1MB, 1)) МБ)"
