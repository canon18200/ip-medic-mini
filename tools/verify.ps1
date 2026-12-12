# ============================================================================
#  IP-MEDIC v2 - tools/verify.ps1   (ASCII-only: safe for PowerShell 5.1)
#  One-click self-proof before the demo / defense:
#    strict smoke -> UI contract -> export demo package -> independent recompute
#  Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File "IP-MEDIC\tools\verify.ps1"
# ============================================================================
$ErrorActionPreference = 'Continue'
$app = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$root = Split-Path -Parent $app
Push-Location $root
$fail = 0

function Step([string]$title, [scriptblock]$body) {
  Write-Host ""
  Write-Host "===== $title =====" -ForegroundColor Cyan
  & $body
  if ($LASTEXITCODE -ne 0) {
    $script:fail++
    Write-Host "-> step failed (exit $LASTEXITCODE)" -ForegroundColor Red
  }
}

Step '1/6 smoke test (strict: placeholder pages fail)' { node "$app\tests\smoke.mjs" --strict }
Step '2/6 UI contract (dead buttons / bad links / orphan principle IDs)' { node "$app\tests\contract.mjs" }
Step '3/6 hostile env (storage blocked / no IndexedDB / no crypto.subtle)' { node "$app\tests\hostile.mjs" }
Step '4/6 export demo recompute package' { node "$app\tools\export-demo-package.mjs" }
Step '6/6 backend (SQLite + login + upload + admin)' {
  $pyExe = $env:PYTHON
  if (-not $pyExe) {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and $cmd.Source -notmatch 'WindowsApps') { $pyExe = $cmd.Source }
  }
  if (-not $pyExe) { $pyExe = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' }
  $env:PYTHON = $pyExe
  node "$app\tests\backend.mjs"
}
Step '5/6 third-party independent recompute' { node "$app\tools\recompute.mjs" "$app\.tmp\demo-package.json" }

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
if ($fail -eq 0) {
  Write-Host "ALL PASS - the three acceptance items are provable on the spot:" -ForegroundColor Green
  Write-Host "  A1 index recomputable by a third party -> step 4 PASS (independent implementation)" -ForegroundColor Green
  Write-Host "  A2 every red flag traces to a principle -> step 1 principle-ID check + 5-link chain in UI" -ForegroundColor Green
  Write-Host "  A3 return conditions really enforced -> step 1 section 8 (forced advance rejected + audit)" -ForegroundColor Green
  Write-Host "Open: IP-MEDIC\index.html  (double-click; on a phone use 'Add to Home Screen')" -ForegroundColor Green
} else {
  Write-Host "$fail step(s) failed - see output above" -ForegroundColor Red
}
Pop-Location
exit $fail
