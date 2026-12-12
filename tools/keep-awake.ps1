# ============================================================================
#  IP-MEDIC · keep-awake.ps1 —— 常驻保持唤醒（无需管理员）
#  作用：用 SetThreadExecutionState 告诉 Windows「有程序在干活，别空闲睡眠」，
#        这样即使电源计划被别的软件改回 15 分钟，也不会因为空闲而睡。
#  用法：
#    powershell -NoProfile -ExecutionPolicy Bypass -File "IP-MEDIC\tools\keep-awake.ps1"
#      -KeepDisplay   连显示器一起保持点亮（默认不保持，允许息屏省电）
#  停止：删掉/杀掉进程即可（脚本退出时自动释放）
# ============================================================================
param(
  [int]$IntervalSeconds = 55,
  [switch]$KeepDisplay
)
$ErrorActionPreference = 'Continue'
$app = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$root = Split-Path -Parent $app
$logDir = Join-Path $root '分享'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
$log = Join-Path $logDir '_keepawake.log'
$pidFile = Join-Path $logDir '_keepawake.pid'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PowerKeepAwake {
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint esFlags);
    public const uint ES_CONTINUOUS       = 0x80000000;
    public const uint ES_SYSTEM_REQUIRED  = 0x00000001;
    public const uint ES_DISPLAY_REQUIRED = 0x00000002;
}
'@

$flags = [uint32]([PowerKeepAwake]::ES_CONTINUOUS -bor [PowerKeepAwake]::ES_SYSTEM_REQUIRED)
if ($KeepDisplay) { $flags = [uint32]($flags -bor [PowerKeepAwake]::ES_DISPLAY_REQUIRED) }

function Log([string]$msg) {
  $line = ('{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg)
  Add-Content -Path $log -Value $line -Encoding UTF8
}

Set-Content -Path $pidFile -Value $PID -Encoding ASCII
Log ("start keep-awake  pid=$PID  flags=0x{0:X8}  display={1}" -f $flags, $KeepDisplay.IsPresent)

$n = 0
try {
  while ($true) {
    $n++
    $r = [PowerKeepAwake]::SetThreadExecutionState($flags)
    if ($r -eq 0) { Log 'WARN SetThreadExecutionState returned 0' }
    if ($n -eq 1 -or $n % 10 -eq 0) { Log ("alive  tick=$n  flags=0x{0:X8}" -f $flags) }
    Start-Sleep -Seconds $IntervalSeconds
  }
}
finally {
  [void][PowerKeepAwake]::SetThreadExecutionState([uint32][PowerKeepAwake]::ES_CONTINUOUS)
  Log ("stop keep-awake  pid=$PID（已释放唤醒锁）")
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
