# server/AIserver/scripts/worker_regression.py ON the kiosk PC (synthetic video, fixture engines, safewatch_dev only):
# the worker's real entry point end to end (scan -> job -> events -> attendance) against the dev DB through the tunnel.
# Stop the long-running worker first (`kiosk-worker.ps1 stop`): one worker at a time.
#   kiosk-regression.ps1               worker_regression.py
#   kiosk-regression.ps1 -Script d23   d23_regression.py (real store + the dev API's enroll route on vf :3001)
param([ValidateSet('worker', 'd23')][string]$Script = 'worker')
$root = 'C:\SafeWatch'; $logs = "$root\logs"
if (Test-Path "$logs\worker.pids") { 'refused: the worker is running (kiosk-worker.ps1 stop first: single-worker rule)'; exit 2 }
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
Get-Content "$root\secrets\worker.env" | Where-Object { $_ -match '^(DB_USER|DB_PASSWORD|DB_NAME)=' } | ForEach-Object { $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v }
$env:DB_HOST = '127.0.0.1'; $env:DB_PORT = '33064'; $env:OV_THREADS = '2'; $env:PYTHONUNBUFFERED = '1'
$tun = Start-Process ssh -PassThru -WindowStyle Hidden -RedirectStandardError "$logs\regression-tunnel.err" -ArgumentList @('-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
  '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$root\keys\known_hosts", '-i', "$root\keys\id_sw_tunnel",
  '-L', '127.0.0.1:33064:127.0.0.1:3306', 'unkno@100.73.32.85')
try {
  $t = Get-Date
  while (-not (Test-NetConnection 127.0.0.1 -Port 33064 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    if ($tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { 'DB tunnel did not open'; exit 2 }
    Start-Sleep 1
  }
  Start-Sleep 3
  "tunnel alive before python: $(-not $tun.HasExited); ssh said: $((Get-Content "$logs\regression-tunnel.err" -ErrorAction SilentlyContinue) -join ' ')"
  $work = "$root\tmp\regression"; Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
  $o = "$logs\regression.out"
  $p = Start-Process "$root\venv\Scripts\python.exe" -PassThru -Wait -WindowStyle Hidden -WorkingDirectory "$root\dev\server\AIserver" `
    -RedirectStandardOutput $o -RedirectStandardError "$o.err" -ArgumentList $(if ($Script -eq 'd23') { 'scripts\d23_regression.py', '--api', 'http://100.73.32.85:3001' } else { 'scripts\worker_regression.py', '--work', $work })
  Get-Content $o | Where-Object { $_ -match 'PASS|FAIL|events|attendance|Error|error' } | Select-Object -Last 20
  Get-Content "$o.err" -Tail 5 | Where-Object { $_ -match 'Error|Traceback|raise' }
  "regression exit $($p.ExitCode) (full log: $o)"
  exit $p.ExitCode
} finally { if (-not $tun.HasExited) { Stop-Process -Id $tun.Id -Force } }
