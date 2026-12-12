# ============================================================================
#  IP-MEDIC · 公网一键分享（Cloudflare Quick Tunnel）
#  让任何网络下的人扫码打开本机网页：本机仍是服务器，隧道只负责「把 8000 端口暴露到公网」。
#
#  用法：
#    powershell -NoProfile -ExecutionPolicy Bypass -File "IP-MEDIC\tools\share_public.ps1"
#    ... -Port 8080            # 换端口
#    ... -Stop                 # 停止隧道（和本脚本起的静态服务）
# ============================================================================
param(
  [int]$Port = 8000,
  [string]$OutDir = "分享",
  [switch]$Stop,
  [switch]$NoQr
)
$ErrorActionPreference = 'Continue'
$AppDir = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$Root   = Split-Path -Parent $AppDir
$BinDir = Join-Path $AppDir "tools\bin"
$CfExe  = Join-Path $BinDir "cloudflared.exe"
$CfLog  = Join-Path $Root "$OutDir\_tunnel_cloudflare.log"
$PngName = "公网访问二维码"

function Find-Python {
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and $cmd.Source -notmatch 'WindowsApps') { return $cmd.Source }
  foreach ($c in @("$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe",
                   "C:\Users\MSI\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe")) {
    if (Test-Path $c) { return $c }
  }
  return $null
}

function Port-Busy([int]$p) {
  return [bool]((netstat -ano | Select-String (":" + $p + "\s") | Where-Object { $_ -match 'LISTENING' }))
}

if ($Stop) {
  Get-Process -Name cloudflared -ErrorAction SilentlyContinue | ForEach-Object {
    try { Stop-Process -Id $_.Id -Force; Write-Host ("stopped cloudflared pid " + $_.Id) -ForegroundColor Green } catch { }
  }
  $line = netstat -ano | Select-String (":" + $Port + "\s") | Where-Object { $_ -match 'LISTENING' } | Select-Object -First 1
  if ($line) {
    $pidv = ($line -split '\s+')[-1]
    try { Stop-Process -Id ([int]$pidv) -Force; Write-Host ("stopped http server pid " + $pidv) -ForegroundColor Green } catch { Write-Host "cannot stop http server (need admin?)" -ForegroundColor Yellow }
  }
  return
}

$py = Find-Python
if (-not $py) { Write-Host "python not found; install Python or start a static server yourself." -ForegroundColor Red; exit 1 }

# 1) cloudflared：没有就用 Python 下载（GitHub release）
if (-not (Test-Path $CfExe)) {
  Write-Host "cloudflared 未找到，正在下载（约 55 MB）..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $dl = @"
import ssl, urllib.request, sys
url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
dst = r"$CfExe"
ctx = ssl.create_default_context()
req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
with urllib.request.urlopen(req, timeout=120, context=ctx) as r, open(dst, "wb") as f:
    while True:
        b = r.read(262144)
        if not b: break
        f.write(b)
print("downloaded", dst)
"@
  $tmp = Join-Path $env:TEMP "ipm_dl_cloudflared.py"
  Set-Content -Path $tmp -Value $dl -Encoding UTF8
  & $py $tmp
  if (-not (Test-Path $CfExe)) { Write-Host "下载失败：请手动下载 cloudflared 放到 IP-MEDIC\tools\bin\cloudflared.exe" -ForegroundColor Red; exit 1 }
}

# 2) 本机静态服务（已占用则复用）
if (Port-Busy $Port) {
  Write-Host ("port " + $Port + " already serving - reuse") -ForegroundColor Yellow
} else {
  Write-Host ("starting static server on " + $Port) -ForegroundColor Cyan
  Start-Process -FilePath $py -ArgumentList @((Join-Path $AppDir "server.py"), "--port", "$Port") -WindowStyle Hidden
  Start-Sleep -Seconds 2
}

# 3) 公网隧道（已有则复用）
$existing = Get-Process -Name cloudflared -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "cloudflared 已在运行，复用现有隧道日志" -ForegroundColor Yellow
} else {
  Write-Host "启动 Cloudflare Quick Tunnel ..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path (Split-Path $CfLog) | Out-Null
  Start-Process -FilePath $CfExe -ArgumentList @("tunnel", "--url", ("http://127.0.0.1:" + $Port), "--no-autoupdate") -WindowStyle Hidden -RedirectStandardError $CfLog -RedirectStandardOutput ($CfLog + ".out")
}

# 4) 从日志里取公网 URL（最多等 45 秒）
$url = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  foreach ($f in @($CfLog, ($CfLog + ".out"))) {
    if (Test-Path $f) {
      $m = Select-String -Path $f -Pattern "https://[a-zA-Z0-9\-]+\.trycloudflare\.com" -AllMatches |
           ForEach-Object { $_.Matches } | ForEach-Object { $_.Value } | Select-Object -First 1
      if ($m) { $url = $m; break }
    }
  }
  if ($url) { break }
}
if (-not $url) { Write-Host "没拿到公网 URL：请检查网络（cloudflared 需要能访问 Cloudflare）" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "==============================================" -ForegroundColor Cyan
Write-Host (" 公网地址 : " + $url) -ForegroundColor Green
Write-Host (" 本机端口 : " + $Port + "   根目录 : " + $AppDir)
Write-Host " 任何人用手机/电脑打开这个地址即可（不需要同一 Wi-Fi）"
Write-Host "==============================================" -ForegroundColor Cyan

# 5) 健康检查（Python TLS，避免 PowerShell 5.1 的 TLS 问题）
Write-Host ""
Write-Host "健康检查 ..." -ForegroundColor Cyan
& $py (Join-Path $AppDir "tools\check_url.py") $url

# 6) 二维码
if (-not $NoQr) {
  $outPath = Join-Path $Root $OutDir
  & $py (Join-Path $AppDir "tools\make_qr.py") $url --out-dir $outPath --name $PngName
  $png = Join-Path $outPath ($PngName + ".png")
  if (Test-Path $png) {
    & $py (Join-Path $AppDir "tools\verify_qr.py") $png $url
    Write-Host (" 二维码 : " + $png) -ForegroundColor Green
    try { Start-Process $png } catch { }
  }
}

$wd = Join-Path $AppDir "tools\watchdog.py"
if (Test-Path $wd) {
  try { Start-Process -FilePath $py -ArgumentList @($wd) -WindowStyle Hidden; Write-Host "已启动隧道守护：公网断线会自动换隧道并重出二维码" -ForegroundColor Green } catch { }
}
Write-Host ""
Write-Host "注意：Quick Tunnel 的地址每次重启都会变；电脑关机/断网即失效。" -ForegroundColor Yellow
Write-Host ("停止：powershell -NoProfile -ExecutionPolicy Bypass -File """ + $PSCommandPath + """ -Stop") -ForegroundColor DarkGray
