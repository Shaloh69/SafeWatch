# SafeWatch DEV stack on the server PC (fixture data, safewatch_dev). Not production.
# Run only what the current task needs (user, 2026-11-09):
#   dev-stack.ps1 start api            # API work, API-only e2e suites
#   dev-stack.ps1 start api,teacher    # a Teacher Portal page
#   dev-stack.ps1 start api,admin      # an Admin Console page
#   dev-stack.ps1 start                # all three (full run-all.mjs)
#   dev-stack.ps1 stop [parts] | status | restart-api
# Processes are created through WMI so they outlive the SSH session. Logs: D:\SafeWatchData\logs\dev\
# Installed copy: D:\SafeWatchData\run\dev-stack.ps1 (copy this file there after changing it).
# R-30 (2026-11-10): the dev dashboards now run on the UniThrift server (deploy/dev-hosts); this PC keeps the dev API.
# admin/teacher stay here only as a fallback (name them explicitly).
param([string]$cmd = 'status', [string]$parts = 'api')
$root = 'D:\SafeWatch'; $logs = 'D:\SafeWatchData\logs\dev'
New-Item -ItemType Directory -Force $logs | Out-Null
# Each part is started AND found by its ABSOLUTE script path under D:\SafeWatch. 2026-11-12: the old relative match
# (`*src\index.js*`) also matched PRODUCTION's API (NSSM, D:\SafeWatchProd, same relative command line), so
# `api stop|restart` killed production's API (NSSM restarted it) and `api start` said "already running" with the dev
# API down. D:\SafeWatchProd\... never contains "D:\SafeWatch\server\" or "D:\SafeWatch\client\".
$all = @(
  @{ n = 'api';     dir = "$root\server\APIserver";     args = "$root\server\APIserver\src\index.js";                                  port = 3001; probe = '/health' },
  @{ n = 'admin';   dir = "$root\client\adminConsole";  args = "$root\client\adminConsole\node_modules\next\dist\bin\next start -p 3100";  port = 3100; probe = '/login' },
  @{ n = 'teacher'; dir = "$root\client\teacherPortal"; args = "$root\client\teacherPortal\node_modules\next\dist\bin\next start -p 3102"; port = 3102; probe = '/login' }
)
$want = $parts.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }
$bad = $want | Where-Object { $_ -notin $all.n }
if ($bad) { "unknown part(s): $($bad -join ', ') (use api, admin, teacher)"; exit 2 }
$sel = $all | Where-Object { $_.n -in $want }
function Procs($s) { Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$($s.args)*" -and $_.CommandLine -notlike '*dev-stack*' } }
function Probe($s) { try { (Invoke-WebRequest "http://127.0.0.1:$($s.port)$($s.probe)" -UseBasicParsing -TimeoutSec 5).StatusCode } catch { if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'down' } } }
function Start-One($s) {
  if (Procs $s) { "$($s.n): already running (pids $((Procs $s).ProcessId -join ','))"; return }
  $line = "cmd.exe /c set NODE_ENV=production&& node $($s.args) >> `"$logs\$($s.n).log`" 2>&1"
  $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = $line; CurrentDirectory = $s.dir }
  "$($s.n): started (wmi rc=$($r.ReturnValue))"
}
# Never stop a service's process (production runs under NSSM on this PC), whatever the match says.
function Stop-One($s) {
  Procs $s | ForEach-Object {
    $parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.ParentProcessId)" -ErrorAction SilentlyContinue).Name
    if ($parent -in @('nssm.exe', 'services.exe', 'winsw.exe')) { "$($s.n): REFUSING to stop pid $($_.ProcessId) (parent $parent = a service, not the dev stack)"; return }
    Stop-Process -Id $_.ProcessId -Force; "$($s.n): stopped pid $($_.ProcessId)"
  }
}
# Startup is slow when the desktop is short of RAM: wait up to 60 s per part instead of a fixed sleep.
function Wait-Up($list) { $t = Get-Date; foreach ($s in $list) { while ((Probe $s) -eq 'down' -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 } } }
switch ($cmd) {
  'start'       { $sel | ForEach-Object { Start-One $_ }; Wait-Up $sel }
  'stop'        { $sel | ForEach-Object { Stop-One $_ } }
  'restart-api' { Stop-One $all[0]; Start-Sleep 2; Start-One $all[0]; Wait-Up @($all[0]) }
}
$all | ForEach-Object { "{0,-8} pids={1,-14} http={2}" -f $_.n, ((Procs $_).ProcessId -join ','), (Probe $_) }
