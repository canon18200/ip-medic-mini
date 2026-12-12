# ============================================================================
#  IP-MEDIC v2 · tools/shot.ps1 — 无头浏览器截图（自查移动端版式）
#  用法：
#    powershell -ExecutionPolicy Bypass -File "IP-MEDIC\tools\shot.ps1" -route overview
#    powershell -ExecutionPolicy Bypass -File "IP-MEDIC\tools\shot.ps1" -route index-calc -w 390 -h 2000
#  输出： IP-MEDIC\.shots\<route>-<w>.png
# ============================================================================
param(
  [string]$route = "overview",
  [int]$w = 390,
  [int]$h = 1600,
  [string]$appRoot = ""
)
$ErrorActionPreference = "Stop"
if (-not $appRoot) { $appRoot = Split-Path -Parent (Split-Path -Parent $PSCommandPath) }
$index = Join-Path $appRoot "index.html"
if (-not (Test-Path $index)) { throw "找不到 $index" }

$candidates = @(
  "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles (x86)\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ }
if (-not $candidates) { throw "未找到 Edge/Chrome，请手动截图" }
$exe = $candidates[0]

$outDir = Join-Path $appRoot ".shots"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir ("{0}-{1}.png" -f ($route -replace '[\\/:*?"<>|]', '_'), $w)

$uri = ([Uri](($index -replace '\\', '/') -replace '^([A-Za-z]):', 'file:///$1:')).AbsoluteUri + "#/" + $route
$profile = Join-Path $env:TEMP ("ipmedic-shot-" + [guid]::NewGuid().ToString("N").Substring(0, 8))

& $exe --headless=new --disable-gpu --hide-scrollbars --no-first-run --no-default-browser-check `
  --disable-extensions --force-device-scale-factor=2 `
  --virtual-time-budget=4000 --window-size="$w,$h" `
  --user-data-dir="$profile" --screenshot="$out" "$uri" 2>$null | Out-Null
Start-Sleep -Milliseconds 300
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
if (Test-Path $out) {
  $f = Get-Item $out
  Write-Output ("OK {0} ({1:N0} bytes)" -f $f.FullName, $f.Length)
} else {
  throw "截图失败：$out"
}
