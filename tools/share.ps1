# ============================================================================
#  IP-MEDIC · 局域网一键分享（ASCII-only，兼容 PowerShell 5.1）
#  做三件事：① 找到局域网 IPv4 ② 起一个静态服务器（默认 8000）③ 生成访问二维码
#
#  用法：
#    powershell -NoProfile -ExecutionPolicy Bypass -File "IP-MEDIC\tools\share.ps1"
#    powershell ... -File "IP-MEDIC\tools\share.ps1" -Port 8080
#    powershell ... -File "IP-MEDIC\tools\share.ps1" -Stop        # 停止服务器
# ============================================================================
param(
  [int]$Port = 8000,
  [string]$OutDir = "分享",
  [switch]$Stop,
  [switch]$NoQr
)
$ErrorActionPreference = 'Continue'
$AppDir = Split-Path -Parent (Split-Path -Parent $PSCommandPath)   # ...\IP-MEDIC
$Root   = Split-Path -Parent $AppDir                               # 项目根目录
$PngName = "局域网访问二维码.png"

function Find-Python {
  # 1) PATH 里的 python（用户在系统里装的那个）
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and $cmd.Source -notmatch 'WindowsApps') { return $cmd.Source }
  # 2) DSH 自带的 python
  $cands = @(
    "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe",
    "C:\Users\MSI\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
  )
  foreach ($c in $cands) { if (Test-Path $c) { return $c } }
  return $null
}

function Get-LanIp {
  # 取「有默认网关」的那块网卡上的 IPv4（排除回环 / APIPA / 虚拟机）
  $best = $null; $fallback = $null
  $blocks = (ipconfig) -join "`n" -split "`r?`n`r?`n"
  foreach ($b in $blocks) {
    if ($b -notmatch 'IPv4') { continue }
    $ip = ([regex]::Match($b, 'IPv4[^:]*:\s*([0-9]{1,3}(\.[0-9]{1,3}){3})')).Groups[1].Value
    if (-not $ip) { continue }
    if ($ip -like '127.*' -or $ip -like '169.254.*') { continue }
    if (-not $fallback) { $fallback = $ip }
    $hasGw = $b -match 'Default Gateway[^:]*:\s*[0-9]'
    if ($hasGw) {
      if ($ip -like '192.168.*' -or $ip -like '10.*' -or $ip -match '^172\.(1[6-9]|2[0-9]|3[01])\.') { return $ip }
      if (-not $best) { $best = $ip }
    }
  }
  if ($best) { return $best }
  return $fallback
}

function Test-PortBusy([int]$p) {
  $busy = $false
  try {
    $busy = [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction Stop)
  } catch {
    $busy = [bool]((netstat -ano | Select-String (":" + $p + "\s") | Where-Object { $_ -match 'LISTENING' }))
  }
  return $busy
}

if ($Stop) {
  $conn = $null
  try { $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop } catch { }
  if ($conn) {
    foreach ($c in @($conn)) {
      try { Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop; Write-Host ("stopped pid " + $c.OwningProcess) -ForegroundColor Green } catch { Write-Host ("cannot stop pid " + $c.OwningProcess) -ForegroundColor Red }
    }
  } else {
    $line = netstat -ano | Select-String (":" + $Port + "\s") | Where-Object { $_ -match 'LISTENING' } | Select-Object -First 1
    if ($line) {
      $pidv = ($line -split '\s+')[-1]
      try { Stop-Process -Id ([int]$pidv) -Force -ErrorAction Stop; Write-Host ("stopped pid " + $pidv) -ForegroundColor Green } catch { Write-Host "cannot stop (need admin?)" -ForegroundColor Red }
    } else { Write-Host "no server on port $Port" -ForegroundColor Yellow }
  }
  return
}

$py = Find-Python
if (-not $py) { Write-Host "python not found. Install Python or run a static server manually." -ForegroundColor Red; exit 1 }

$ip = Get-LanIp
if (-not $ip) { Write-Host "LAN IPv4 not found (are you connected to Wi-Fi / LAN?)" -ForegroundColor Red; exit 1 }

if (Test-PortBusy $Port) {
  Write-Host ("port " + $Port + " already serving - reuse it") -ForegroundColor Yellow
} else {
  Write-Host ("starting static server: " + $py + " tools/serve.py --port " + $Port + " --dir " + $AppDir) -ForegroundColor Cyan
  Start-Process -FilePath $py -ArgumentList @((Join-Path $AppDir "server.py"), "--port", "$Port") -WindowStyle Hidden
  Start-Sleep -Seconds 2
}

# 自测：本机回环 + 局域网 IP 都要能 200
$url = "http://$ip`:$Port/index.html"
$okLocal = $false; $okLan = $false
try { $r = Invoke-WebRequest -Uri ("http://127.0.0.1:" + $Port + "/index.html") -UseBasicParsing -TimeoutSec 8; $okLocal = ($r.StatusCode -eq 200) } catch { }
try { $r2 = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 8; $okLan = ($r2.StatusCode -eq 200) } catch { }
if (-not $okLocal) { Write-Host "WARN: localhost check failed" -ForegroundColor Red }
Write-Host ""
Write-Host "==============================================" -ForegroundColor Cyan
Write-Host (" URL : " + $url) -ForegroundColor Green
Write-Host (" LAN : " + $ip + "   port: " + $Port + "   root: " + $AppDir)
Write-Host (" HTTP: localhost=" + $okLocal + "  lan-ip=" + $okLan)
Write-Host "==============================================" -ForegroundColor Cyan
if (-not $okLan) { Write-Host "LAN 访问不通：多半是 Windows 防火墙拦截入站 8000。请在弹出的防火墙提示里允许，或以管理员执行：" -ForegroundColor Yellow; Write-Host ("  netsh advfirewall firewall add rule name=""IP-MEDIC 8000"" dir=in action=allow protocol=TCP localport=" + $Port) -ForegroundColor Yellow }

if (-not $NoQr) {
  $outPath = Join-Path $Root $OutDir
  Write-Host ""
  Write-Host "generating QR ..." -ForegroundColor Cyan
  & $py (Join-Path $AppDir "tools\make_qr.py") $url --out-dir $outPath
  $png = Join-Path $outPath $PngName
  if (Test-Path $png) {
    & $py (Join-Path $AppDir "tools\verify_qr.py") $png $url
    Write-Host (" QR  : " + $png) -ForegroundColor Green
    try { Start-Process $png } catch { }
  }
}
Write-Host ""
Write-Host "手机与电脑连同一个 Wi-Fi，扫码即可打开（也可手动输入上面的 URL）。" -ForegroundColor Cyan
Write-Host ("停止服务：powershell -NoProfile -ExecutionPolicy Bypass -File """ + $PSCommandPath + """ -Stop") -ForegroundColor DarkGray
