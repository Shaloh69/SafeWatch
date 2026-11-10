# The detached body of `kiosk-worker.ps1 start` (runs below-normal; children inherit it). Opens the MySQL tunnel and
# the two SMB shares, runs the worker in the foreground, and tears both down when the worker exits.
$root = 'C:\SafeWatch'; $repo = "$root\dev"; $logs = "$root\logs"; $log = "$logs\worker.log"; $srv = '100.73.32.85'
function Log($m) { Add-Content $log ("{0:s} [run] {1}" -f (Get-Date), $m) }
# worker.env -> this process's environment (never echoed)
Get-Content "$root\secrets\worker.env" | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v
}
$env:DB_HOST = '127.0.0.1'; $env:DB_PORT = '33064'
$env:RECORDINGS_DIR = "\\$srv\SafeWatchDevRec"; $env:CLIPS_DIR = "\\$srv\SafeWatchDevClips"
$env:API_SERVER_URL = "http://${srv}:3001"
$env:MODEL_PATH = "$root\models\ppe.pt"; $env:PPE_BACKEND = 'openvino'; $env:OV_THREADS = '2'
$env:WORKER_ID = 'kiosk-plnv8vd'; $env:APP_TZ = 'Asia/Manila'; $env:PYTHONUNBUFFERED = '1'
$ids = @{ run = $PID }
try {
  $tun = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @('-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$root\keys\known_hosts", '-i', "$root\keys\id_sw_tunnel",
    '-L', '127.0.0.1:33064:127.0.0.1:3306', "unkno@$srv")
  $ids.tunnel = $tun.Id
  $t = Get-Date
  while (-not (Test-NetConnection 127.0.0.1 -Port 33064 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    if ($tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { Log 'DB tunnel did not open'; exit 2 }
    Start-Sleep 1
  }
  foreach ($s in 'SafeWatchDevRec', 'SafeWatchDevClips') {
    $out = net use "\\$srv\$s" $env:SMB_PASSWORD "/user:$env:SMB_USER" /persistent:no 2>&1
    if ($LASTEXITCODE -ne 0 -and "$out" -notmatch 'already') { Log "net use \\$srv\$s failed: $out"; exit 3 }
  }
  Remove-Item env:SMB_PASSWORD
  Log "tunnel pid $($tun.Id) up, shares connected; starting worker"
  $w = Start-Process "$root\venv\Scripts\python.exe" -ArgumentList '-m', 'app.worker' -WorkingDirectory "$repo\server\AIserver" `
    -PassThru -WindowStyle Hidden -RedirectStandardOutput "$logs\worker.out.log" -RedirectStandardError "$logs\worker.err.log"
  $ids.worker = $w.Id
  $wd = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    "$repo\deploy\dev-hosts\kiosk-watchdog.ps1", $w.Id
  $ids.watchdog = $wd.Id
  $ids | ConvertTo-Json | Set-Content "$logs\worker.pids"
  $w.WaitForExit()
  Log "worker exited ($($w.ExitCode))"
} finally {
  if ($tun -and -not $tun.HasExited) { Stop-Process -Id $tun.Id -Force }
  foreach ($s in 'SafeWatchDevRec', 'SafeWatchDevClips') { net use "\\$srv\$s" /delete /y 2>&1 | Out-Null }
  Remove-Item "$logs\worker.pids" -ErrorAction SilentlyContinue
  Log 'tunnel closed, shares disconnected'
}
