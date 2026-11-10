# PRODUCTION code update on the server PC (P2: only with the owner's yes). Run AFTER the release has put the commit in
# D:\SafeWatchProd (from the laptop: node tools/dev-hosts.mjs release vf --yes-production). Installs dependencies and
# builds both dashboards in the production checkout (same-origin build: NEXT_PUBLIC_API_URL empty, so the changing
# Quick Tunnel URL needs no rebuild). Services: left as they are; if any SafeWatch service is RUNNING it refuses unless
# -Restart (then: stop, build, start). Database changes are separate: prod-migrate.ps1.
#   powershell -File D:\SafeWatchProd\deploy\server-pc\prod-update.ps1 [-Restart]
param([switch]$Restart, [string]$Root = 'D:\SafeWatchProd')
$ErrorActionPreference = 'Continue'
$running = @(Get-Service 'SafeWatch*' -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running')
if ($running.Count -and -not $Restart) { "REFUSED: running: $($running.Name -join ', ') (pass -Restart to stop, build and start them)"; exit 5 }
"production checkout: $(git -C $Root rev-parse --short HEAD) $(git -C $Root log -1 --format=%s)"
if ($running.Count) { & "$Root\deploy\server-pc\prod-services.ps1" -Action stop | Out-Null; 'services stopped' }
function Step($dir, $cmd) {
  Push-Location "$Root\$dir"; "== $dir> $cmd"
  cmd /c "$cmd 2>&1" | Select-Object -Last 3
  $rc = $LASTEXITCODE; Pop-Location
  if ($rc -ne 0) { "FAILED ($rc): $dir> $cmd  (services left stopped)"; exit $rc }
}
Step 'server\APIserver' 'npm ci --no-audit --no-fund'
foreach ($app in 'client\adminConsole', 'client\teacherPortal') {
  # .env.production.local comes from prod-env.ps1 (API URL empty + the app name): never rewritten here
  if (-not (Test-Path "$Root\$app\.env.production.local")) { "REFUSED: $app\.env.production.local missing (run prod-env.ps1 first)"; exit 6 }
  Step $app 'npm ci --no-audit --no-fund'
  Step $app 'node node_modules\next\dist\bin\next build'
}
if ($running.Count) { & "$Root\deploy\server-pc\prod-services.ps1" -Action start; 'services started again' }
'update done'
