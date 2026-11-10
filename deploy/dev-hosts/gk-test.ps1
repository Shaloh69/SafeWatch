# Run tests/e2e/run-all.mjs ON the UniThrift server (called by `node tools/dev-hosts.mjs test [args]`).
# Opens the DB tunnel to the SafeWatch server (forward-only key), starts the dashboards it needs, runs, then closes
# everything it opened. Secrets: E:\SafeWatch\secrets\e2e.env (DB_*, API/ADMIN/TEACHER, restart + remote-suite cmds).
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$runArgs)
$root = 'E:\SafeWatch'; $repo = "$root\dev"
$env:PLAYWRIGHT_BROWSERS_PATH = "$root\pw-browsers"
$noUi = $runArgs -contains '--no-ui'
if ($runArgs -contains '--own-api') { 'refused: --own-api starts an API here; the dev API lives on the SafeWatch server'; exit 2 }

# DB tunnel: 127.0.0.1:33063 -> SafeWatch server 127.0.0.1:3306 (key can do nothing else).
$tun = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @(
  '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'IdentitiesOnly=yes',
  '-i', "$env:USERPROFILE\.ssh\id_sw_tunnel", '-L', '127.0.0.1:33063:127.0.0.1:3306', 'unkno@100.73.32.85')
$t = Get-Date
while (-not (Test-NetConnection 127.0.0.1 -Port 33063 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
  if ($tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { 'DB tunnel did not open'; exit 2 }
  Start-Sleep 1
}
$started = @()
try {
  if (-not $noUi) {
    foreach ($n in 'admin', 'teacher') {
      $out = & "$PSScriptRoot\gk-dash.ps1" start $n
      $out | Select-String '^(admin|teacher)\s' | ForEach-Object { $_.Line }
      if ($LASTEXITCODE -eq 4) { $out; exit 4 }
      $started += $n
    }
  }
  Set-Location $repo
  node --env-file="$root\secrets\e2e.env" tests\e2e\run-all.mjs @runArgs
  $rc = $LASTEXITCODE
} finally {
  foreach ($n in $started) { & "$PSScriptRoot\gk-dash.ps1" stop $n | Out-Null }
  if (-not $tun.HasExited) { Stop-Process -Id $tun.Id -Force }
}
exit $rc
