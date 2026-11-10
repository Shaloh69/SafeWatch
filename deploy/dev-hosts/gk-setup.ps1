# SafeWatch dev on the UniThrift SERVER (desktop-gklhcri). SafeWatch is a guest here: live EcoCharge + UniThrift
# and UniThrift's own dev stack run on this box. Everything of ours lives under E:\SafeWatch (C: has ~5 GB free).
#   gk-setup.ps1 deps       npm ci in APIserver, tests/e2e and both dashboards (cache on E:)
#   gk-setup.ps1 build      write the dashboards' .env.local (dev API on the SafeWatch server) and next build both
#   gk-setup.ps1 browsers   Playwright Chromium into E:\SafeWatch\pw-browsers
#   gk-setup.ps1 all
#   gk-setup.ps1 bg <step>  run <step> detached (WMI, outlives ssh), below-normal; prints the PID; log E:\SafeWatch\logs\setup-<step>.log
param([string]$what = 'all', [string]$step = '', [string]$only = '')
if ($what -eq 'bg') {
  New-Item -ItemType Directory -Force E:\SafeWatch\logs | Out-Null
  $log = "E:\SafeWatch\logs\setup-$step.log"
  $bat = "E:\SafeWatch\logs\setup-$step.bat"
  $extra = if ($only) { " -only $only" } else { '' }
  Set-Content $bat -Encoding ascii -Value "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath $step$extra > $log 2>&1`r`necho EXIT %ERRORLEVEL% >> $log"
  $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
  $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = "cmd.exe /c $bat"; CurrentDirectory = 'E:\SafeWatch'; ProcessStartupInformation = $si }
  "started '$step' detached: pid $($r.ProcessId) (rc $($r.ReturnValue)); log $log"
  exit 0
}
$ErrorActionPreference = 'Continue'
$root = 'E:\SafeWatch'; $repo = "$root\dev"
$env:npm_config_cache = "$root\npm-cache"; $env:PLAYWRIGHT_BROWSERS_PATH = "$root\pw-browsers"
$env:TEMP = "$root\tmp"; $env:TMP = "$root\tmp"; New-Item -ItemType Directory -Force $env:TEMP | Out-Null
$devApi = 'http://100.73.32.85:3001'
function Step($dir, $cmd) {
  Push-Location "$repo\$dir"; "== $dir> $cmd"
  cmd /c "$cmd 2>&1"   # full output: in bg mode it all lands in the step log
  $rc = $LASTEXITCODE; Pop-Location
  if ($rc -ne 0) { "FAILED ($rc): $dir> $cmd"; exit $rc }
}
if ($what -in 'deps', 'all') {
  $dirs = if ($only) { @("client\$only") } else { 'server\APIserver', 'tests\e2e', 'client\adminConsole', 'client\teacherPortal' }
  foreach ($d in $dirs) {
    Step $d 'npm ci --no-audit --no-fund'
    # npm ci can print "added N packages" and still leave a hole (an orphaned earlier npm ci raced it on 2026-11-10).
    if ($d -like 'client\*' -and -not (Test-Path "$repo\$d\node_modules\next\dist\bin\next")) { "FAILED: $d has no next after npm ci"; exit 7 }
  }
}
if ($what -in 'build', 'all') {
  $env:NODE_OPTIONS = '--max-old-space-size=1536'   # guest on a shared box: cap the build's heap
  $apps = if ($only) { @("client\$only") } else { 'client\adminConsole', 'client\teacherPortal' }
  foreach ($d in $apps) {
    $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
    if ($free -lt 3.6) { "NOT building $d`: {0:N1} GB free < 3.6 GB (UniThrift's dev watchdog acts at 3 GB)" -f $free; exit 4 }
    Set-Content -Path "$repo\$d\.env.local" -Value "NEXT_PUBLIC_API_URL=$devApi" -Encoding ascii
    Step $d 'node node_modules\next\dist\bin\next build'   # not npx: npx stalled 7+ min on the registry here
  }
}
if ($what -in 'browsers', 'all') { Step 'tests\e2e' 'node node_modules\playwright\cli.js install chromium' }
# No scheduled tasks on this shared box: dashboards start on demand (gk-dash.ps1), nothing persists.
