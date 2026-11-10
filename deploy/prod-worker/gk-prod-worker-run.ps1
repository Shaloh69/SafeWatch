# PRODUCTION offline worker on gk (R-28: the UniThrift server, NIGHTS only, as a guest). The detached body of
# `gk-prod-worker.ps1 start`: opens the MySQL tunnel and the two production SMB shares, runs the worker from the
# PRODUCTION checkout (E:\SafeWatch\prod, updated only by `dev-hosts.mjs release gk --yes-production`), and tears both
# down when it exits. The worker exits by itself when WORKER_WINDOW closes (a running job is finished first).
$root = 'E:\SafeWatch'; $repo = "$root\prod"; $logs = "$root\logs"; $log = "$logs\prod-worker.log"; $srv = '100.73.32.85'
function Log($m) { Add-Content $log ("{0:s} [run] {1}" -f (Get-Date), $m) }
# prod-worker.env -> this process's environment (never echoed). Production DB only.
Get-Content "$root\secrets\prod-worker.env" | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v
}
if ($env:DB_NAME -ne 'safewatch') { Log "refused: prod-worker.env DB_NAME is '$env:DB_NAME', not safewatch"; exit 6 }
if (-not $env:WORKER_WINDOW) { Log 'refused: WORKER_WINDOW missing (gk runs the worker at night only, R-28)'; exit 6 }
$env:DB_HOST = '127.0.0.1'; $env:DB_PORT = '33066'
$env:RECORDINGS_DIR = "\\$srv\SafeWatchRec"; $env:CLIPS_DIR = "\\$srv\SafeWatchClips"
$env:PPE_BACKEND = 'openvino'; $env:MODEL_PATH = "$root\models\ppe.pt"; $env:OPENVINO_MODEL_DIR = "$root\models\ppe_openvino_model"
$env:INSIGHTFACE_ROOT = "$root\insightface"; $env:OV_THREADS = '4'
$env:WORKER_ID = 'gk-gklhcri'; $env:APP_TZ = 'Asia/Manila'; $env:PYTHONUNBUFFERED = '1'
$env:TEMP = "$root\tmp"; $env:TMP = "$root\tmp"
$ids = @{ run = $PID }
try {
  # MySQL forward-only key (the same restricted key gk's e2e runner uses: forwards to 127.0.0.1:3306, nothing else;
  # the production DB is reached with the production DB user from prod-worker.env)
  $tun = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @('-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'IdentitiesOnly=yes', '-i', "$env:USERPROFILE\.ssh\id_sw_tunnel", '-L', '127.0.0.1:33066:127.0.0.1:3306', "unkno@$srv")
  $ids.tunnel = $tun.Id
  $t = Get-Date
  while (-not (Test-NetConnection 127.0.0.1 -Port 33066 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    if ($tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { Log 'DB tunnel did not open'; exit 2 }
    Start-Sleep 1
  }
  foreach ($s in 'SafeWatchRec', 'SafeWatchClips') {
    $out = net use "\\$srv\$s" $env:SMB_PASSWORD "/user:$env:SMB_USER" /persistent:no 2>&1
    if ($LASTEXITCODE -ne 0 -and "$out" -notmatch 'already') { Log "net use \\$srv\$s failed: $out"; exit 3 }
  }
  Remove-Item env:SMB_PASSWORD
  Log "tunnel pid $($tun.Id) up, production shares connected; worker window $env:WORKER_WINDOW"
  $w = Start-Process "$root\venv\Scripts\python.exe" -ArgumentList '-m', 'app.worker' -WorkingDirectory "$repo\server\AIserver" `
    -PassThru -WindowStyle Hidden -RedirectStandardOutput "$logs\prod-worker.out.log" -RedirectStandardError "$logs\prod-worker.err.log"
  $ids.worker = $w.Id
  $wd = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    "$repo\deploy\prod-worker\gk-prod-watchdog.ps1", $w.Id
  $ids.watchdog = $wd.Id
  $ids | ConvertTo-Json | Set-Content "$logs\prod-worker.pids"
  $w.WaitForExit()
  Log "worker exited ($($w.ExitCode))"
} finally {
  if ($tun -and -not $tun.HasExited) { Stop-Process -Id $tun.Id -Force }
  foreach ($s in 'SafeWatchRec', 'SafeWatchClips') { net use "\\$srv\$s" /delete /y 2>&1 | Out-Null }
  Remove-Item "$logs\prod-worker.pids" -ErrorAction SilentlyContinue
  Log 'tunnel closed, shares disconnected'
}
