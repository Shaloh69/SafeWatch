# SafeWatch dev offline worker on the UniThrift KIOSK PC, ON DEMAND (no scheduled tasks, nothing survives a stop or
# reboot). This PC runs the LIVE UniThrift kiosk: we run below-normal, on 2 of the i3's 4 threads, and yield on RAM.
#   kiosk-worker.ps1 start|stop|status
# Needs (once): C:\SafeWatch\venv, C:\SafeWatch\models (ppe.pt + ppe_openvino_model), buffalo_l under the ssh user's
# ~\.insightface, C:\SafeWatch\secrets\worker.env (DB_USER/DB_PASSWORD/DB_NAME of safewatch_dev, INTERNAL_API_KEY,
# SMB_USER/SMB_PASSWORD for swworker), C:\SafeWatch\keys\{id_sw_tunnel,known_hosts}. See deploy/dev-hosts/README.md.
param([string]$cmd = 'status')
$root = 'C:\SafeWatch'; $repo = "$root\dev"; $logs = "$root\logs"; $pidf = "$logs\worker.pids"
New-Item -ItemType Directory -Force $logs | Out-Null
function FreeGB { (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB }
function Pids { if (Test-Path $pidf) { Get-Content $pidf | ConvertFrom-Json } }
function Alive($id) { $id -and (Get-Process -Id $id -ErrorAction SilentlyContinue) }
switch ($cmd) {
  'start' {
    $p = Pids
    if ($p -and (Alive $p.run)) { "already running (run pid $($p.run))"; break }
    foreach ($need in "$root\venv\Scripts\python.exe", "$root\secrets\worker.env", "$root\keys\id_sw_tunnel", "$root\keys\known_hosts", "$root\models\ppe.pt") {
      if (-not (Test-Path $need)) { "missing: $need (see deploy/dev-hosts/README.md)"; exit 2 }
    }
    if ((FreeGB) -lt 4) { "NOT started: {0:N1} GB free < 4 GB (live kiosk machine)" -f (FreeGB); exit 4 }
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{
      CommandLine = "powershell -NoProfile -ExecutionPolicy Bypass -File $repo\deploy\dev-hosts\kiosk-worker-run.ps1"
      CurrentDirectory = $root; ProcessStartupInformation = $si }
    "started run pid $($r.ProcessId) (rc $($r.ReturnValue)); log $logs\worker.log"
    Start-Sleep 20; Get-Content "$logs\worker.log" -Tail 6 -ErrorAction SilentlyContinue
  }
  'stop' {
    $p = Pids
    if ($p -and (Alive $p.worker)) {   # the real interpreter is the launcher's child
      Get-CimInstance Win32_Process -Filter "ParentProcessId=$($p.worker)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; "stopped worker child pid $($_.ProcessId)" }
    }
    foreach ($k in 'worker', 'run', 'tunnel', 'watchdog') { if ($p -and (Alive $p.$k)) { Stop-Process -Id $p.$k -Force; "stopped $k pid $($p.$k)" } }
    foreach ($s in 'SafeWatchDevRec', 'SafeWatchDevClips') { net use "\\100.73.32.85\$s" /delete /y 2>&1 | Out-Null }
    Remove-Item $pidf -ErrorAction SilentlyContinue
  }
  'status' {
    $p = Pids
    if (-not $p) { 'worker: not running' }
    else { foreach ($k in 'run', 'worker', 'tunnel', 'watchdog') { "{0,-8} pid={1,-7} alive={2}" -f $k, $p.$k, [bool](Alive $p.$k) } }
    if ($p -and (Alive $p.worker)) {
      # venv launcher + the real interpreter (its child)
      $ids = @($p.worker) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($p.worker)" | ForEach-Object { $_.ProcessId })
      "worker RSS {0:N0} MB (pids {1})" -f ((($ids | ForEach-Object { (Get-Process -Id $_ -ErrorAction SilentlyContinue).WorkingSet64 }) | Measure-Object -Sum).Sum / 1MB), ($ids -join ',')
    }
    "free RAM {0:N1} GB" -f (FreeGB)
    Get-Content "$logs\worker.log" -Tail 4 -ErrorAction SilentlyContinue
  }
}
