# Run ONE e2e suite on gk with its FULL output (run-all prints only PASS/FAIL per suite). Same DB tunnel and env file as
# gk-test.ps1; no dashboards started (API suites). Extra env (e.g. REC_FIXTURE, LIVE_CAM) is inherited from the caller.
#   node tools/dev-hosts.mjs on gk -- '& .\deploy\dev-hosts\gk-run-suite.ps1 recordings-api.mjs'
param([Parameter(Mandatory)][string]$Suite, [string[]]$SuiteArgs = @())
$root = 'E:\SafeWatch'; $repo = "$root\dev"
$env:PLAYWRIGHT_BROWSERS_PATH = "$root\pw-browsers"   # UI suites (dashboards must be running: dev-hosts.mjs dash start all)
$tun = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @(
  '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'IdentitiesOnly=yes',
  '-i', "$env:USERPROFILE\.ssh\id_sw_tunnel", '-L', '127.0.0.1:33063:127.0.0.1:3306', 'unkno@100.73.32.85')
$t = Get-Date
while (-not (Test-NetConnection 127.0.0.1 -Port 33063 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
  if ($tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { 'DB tunnel did not open'; exit 2 }
  Start-Sleep 1
}
try {
  Set-Location $repo
  node --env-file="$root\secrets\e2e.env" "tests\e2e\$Suite" @SuiteArgs 2>&1 | ForEach-Object { "$_" }
  $rc = $LASTEXITCODE
} finally {
  if (-not $tun.HasExited) { Stop-Process -Id $tun.Id -Force }
}
exit $rc
