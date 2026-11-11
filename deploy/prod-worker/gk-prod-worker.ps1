# PRODUCTION offline worker on gk (R-28, user 2026-11-11: the UniThrift server, NIGHTS only). Every action here is
# production (P2: each needs the owner's yes). gk is a GUEST machine: below-normal priority, 4 of 12 threads, yields
# on RAM, stops only by OUR pids.
#   gk-prod-worker.ps1 status
#   gk-prod-worker.ps1 start              start now (refuses outside WORKER_WINDOW: the worker would exit at once)
#   gk-prod-worker.ps1 stop
#   gk-prod-worker.ps1 schedule-install   the ONE persistent thing on gk: a daily task at the window's start that runs
#                                         `start` (S4U: no password stored; StartWhenAvailable: a missed start runs
#                                         when gk comes back, and the worker itself exits if the window has closed)
#   gk-prod-worker.ps1 schedule-remove
# Needs: E:\SafeWatch\prod (dev-hosts.mjs release gk --yes-production), E:\SafeWatch\venv + models + insightface (the
# R-28 measurement setup), E:\SafeWatch\secrets\prod-worker.env (from vf-prod-access.ps1), ~\.ssh\id_sw_tunnel.
param([string]$cmd = 'status')
$root = 'E:\SafeWatch'; $repo = "$root\prod"; $logs = "$root\logs"; $pidf = "$logs\prod-worker.pids"; $task = 'SafeWatchProdWorker'
New-Item -ItemType Directory -Force $logs, "$root\tmp" | Out-Null
function FreeGB { (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB }
function Pids { if (Test-Path $pidf) { Get-Content $pidf | ConvertFrom-Json } }
function Alive($id) { $id -and (Get-Process -Id $id -ErrorAction SilentlyContinue) }
function Window { (Get-Content "$root\secrets\prod-worker.env" -ErrorAction SilentlyContinue | Where-Object { $_ -match '^WORKER_WINDOW=' }) -replace '^WORKER_WINDOW=', '' }
function Inside($w) {   # same rule as app/worker/nightwindow.py, APP_TZ Asia/Manila (UTC+8, no DST)
  if ($w -notmatch '^(\d\d):(\d\d)-(\d\d):(\d\d)$') { return $false }
  $now = [DateTime]::UtcNow.AddHours(8); $m = $now.Hour * 60 + $now.Minute
  $s = [int]$Matches[1] * 60 + [int]$Matches[2]; $e = [int]$Matches[3] * 60 + [int]$Matches[4]
  if ($s -eq $e) { return $true }; if ($s -lt $e) { return ($m -ge $s -and $m -lt $e) }; return ($m -ge $s -or $m -lt $e)
}
switch ($cmd) {
  'start' {
    $p = Pids
    if ($p -and (Alive $p.run)) { "already running (run pid $($p.run))"; break }
    foreach ($need in "$root\venv\Scripts\python.exe", "$root\secrets\prod-worker.env", "$env:USERPROFILE\.ssh\id_sw_tunnel",
      "$root\models\ppe_openvino_model", "$root\insightface\models\buffalo_l", "$repo\server\AIserver\app\worker\__main__.py") {
      if (-not (Test-Path $need)) { "missing: $need (see deploy/prod-worker/README.md)"; exit 2 }
    }
    $w = Window
    if (-not (Inside $w)) { "not started: outside WORKER_WINDOW '$w' (Asia/Manila)"; exit 0 }
    if ((FreeGB) -lt 4.5) { "NOT started: {0:N1} GB free < 4.5 GB (guest on the UniThrift server)" -f (FreeGB); exit 4 }
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{
      CommandLine = "powershell -NoProfile -ExecutionPolicy Bypass -File $repo\deploy\prod-worker\gk-prod-worker-run.ps1"
      CurrentDirectory = $root; ProcessStartupInformation = $si }
    "started run pid $($r.ProcessId) (rc $($r.ReturnValue)); log $logs\prod-worker.log"
  }
  'stop' {
    $p = Pids
    if ($p -and (Alive $p.worker)) {
      Get-CimInstance Win32_Process -Filter "ParentProcessId=$($p.worker)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; "stopped worker child pid $($_.ProcessId)" }
    }
    foreach ($k in 'worker', 'run', 'tunnel', 'watchdog') { if ($p -and (Alive $p.$k)) { Stop-Process -Id $p.$k -Force; "stopped $k pid $($p.$k)" } }
    foreach ($s in 'SafeWatchRec', 'SafeWatchClips') { net use "\\100.73.32.85\$s" /delete /y 2>&1 | Out-Null }
    Remove-Item $pidf -ErrorAction SilentlyContinue
  }
  'status' {
    $p = Pids
    if (-not $p) { 'production worker: not running' } else { foreach ($k in 'run', 'worker', 'tunnel', 'watchdog') { "{0,-8} pid={1,-7} alive={2}" -f $k, $p.$k, [bool](Alive $p.$k) } }
    "window: '$(Window)' (inside now: $(Inside (Window)))"
    $t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
    "schedule: $(if ($t) { "$($t.State), next run $((Get-ScheduledTaskInfo -TaskName $task).NextRunTime)" } else { 'not installed' })"
    "production checkout: $(if (Test-Path "$repo\.git") { git -C $repo rev-parse --short HEAD } else { 'missing' })"
    "free RAM {0:N1} GB" -f (FreeGB)
    Get-Content "$logs\prod-worker.log" -Tail 4 -ErrorAction SilentlyContinue
  }
  'schedule-install' {
    $w = Window
    if ($w -notmatch '^(\d\d:\d\d)-') { "refused: WORKER_WINDOW missing or malformed in prod-worker.env ('$w')"; exit 6 }
    # Task times are this PC's local time; gk runs in UTC+8 like APP_TZ (checked below so a different zone is caught).
    if ([TimeZoneInfo]::Local.BaseUtcOffset.TotalHours -ne 8) { "refused: gk's time zone is not UTC+8; convert $($Matches[1]) first"; exit 7 }
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File $repo\deploy\prod-worker\gk-prod-worker.ps1 start" -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -Daily -At $Matches[1]
    # The token's own name: over OpenSSH gk reports USERDOMAIN=WORKGROUP, and 'WORKGROUP\transfer' maps to no SID (0x80070534).
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $principal = New-ScheduledTaskPrincipal -UserId $me -LogonType S4U -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -Priority 7
    try { Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -ErrorAction Stop | Out-Null }
    catch { "schedule-install FAILED: $($_.Exception.Message)"; exit 8 }
    "installed '$task': daily at $($Matches[1]) as $me (S4U), runs 'start'; remove with schedule-remove"
  }
  'schedule-remove' {
    if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $task -Confirm:$false; "removed '$task'" } else { 'not installed' }
  }
}
