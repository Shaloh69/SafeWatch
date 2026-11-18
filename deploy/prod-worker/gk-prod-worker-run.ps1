# PRODUCTION offline worker on gk (R-28: the UniThrift server, NIGHTS only, as a guest). The detached body of
# `gk-prod-worker.ps1 start`: opens the MySQL tunnel and the two production SMB shares, runs the worker from the
# PRODUCTION checkout (E:\SafeWatch\prod, updated only by `dev-hosts.mjs release gk --yes-production`), and tears both
# down when it exits. The worker exits by itself when WORKER_WINDOW closes (a running job is finished first).
# 2026-11-13 RESUME: when the watchdog stopped the worker for RAM (it leaves a marker), wait INSIDE the window until free
# RAM has stayed at/above the start floor (4.5 GB) for 5 min, then start it again (max 6 per night). Before this, a stop
# at 23:50 / 01:00 ended the night's processing. A crash or the worker's own window exit is not retried.
# -Test (dev only): own root (not E:\SafeWatch), fake worker, no env file / tunnel / shares; thresholds from SW_* env.
param([switch]$Test, [string]$TestRoot = '')
. "$PSScriptRoot\gk-prod-common.ps1"   # FreeGB, Inside
$root = 'E:\SafeWatch'; $srv = '100.73.32.85'
if ($Test) {
  if (-not $TestRoot -or $TestRoot -eq $root) { 'refused: -Test needs its own -TestRoot (never the production root)'; exit 9 }
  $root = $TestRoot
}
$repo = "$root\prod"; $logs = "$root\logs"; $log = "$logs\prod-worker.log"; $flag = "$logs\prod-worker.ramstop"
New-Item -ItemType Directory -Force $logs | Out-Null
function Log($m) { Add-Content $log ("{0:s} [run] {1}" -f (Get-Date), $m) }
$num = { param($name, $dflt) $v = [Environment]::GetEnvironmentVariable($name); if ($v) { [double]$v } else { $dflt } }
$stopFree = & $num 'SW_STOP_FREE_GB' 3.2; $resumeFree = & $num 'SW_RESUME_FREE_GB' 4.5
$sustainS = & $num 'SW_RESUME_SUSTAIN_S' 300; $pollS = & $num 'SW_RESUME_POLL_S' 60; $maxResumes = & $num 'SW_MAX_RESUMES' 6

if (-not $Test) {
  # prod-worker.env -> this process's environment (never echoed). Production DB only.
  Get-Content "$root\secrets\prod-worker.env" | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v
  }
  if ($env:DB_NAME -ne 'safewatch') { Log "refused: prod-worker.env DB_NAME is '$env:DB_NAME', not safewatch"; exit 6 }
}
if (-not $env:WORKER_WINDOW) { Log 'refused: WORKER_WINDOW missing (gk runs the worker at night only, R-28)'; exit 6 }
if (-not $Test) {
  $env:DB_HOST = '127.0.0.1'; $env:DB_PORT = '33066'
  $env:RECORDINGS_DIR = "\\$srv\SafeWatchRec"; $env:CLIPS_DIR = "\\$srv\SafeWatchClips"
  $env:PPE_BACKEND = 'openvino'; $env:MODEL_PATH = "$root\models\ppe.pt"; $env:OPENVINO_MODEL_DIR = "$root\models\ppe_openvino_model"
  $env:INSIGHTFACE_ROOT = "$root\insightface"
  # OpenVINO threads: OV_THREADS from prod-worker.env (owner 2026-11-18: 8 while testing), else 4
  if (-not $env:OV_THREADS) { $env:OV_THREADS = '4' }
  $env:WORKER_ID = 'gk-gklhcri'; $env:APP_TZ = 'Asia/Manila'; $env:PYTHONUNBUFFERED = '1'
  $env:TEMP = "$root\tmp"; $env:TMP = "$root\tmp"
}
$ids = @{ run = $PID }

function Start-Worker {
  if ($Test) {   # stands in for python -m app.worker: just stays alive until stopped
    $secs = if ($env:SW_TEST_WORKER_S) { [int]$env:SW_TEST_WORKER_S } else { 3600 }   # >0: the fake worker exits by itself
    $code = if ($env:SW_TEST_WORKER_EXIT) { [int]$env:SW_TEST_WORKER_EXIT } else { 0 }   # tests: fake a crash
    $w = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', "Start-Sleep $secs; exit $code"
  } else {
    # keep the previous run's logs (2026-11-18: each start overwrote prod-worker.err.log, which erased the traceback of
    # the 02:26 crash): rotate to a timestamped copy, keep the newest 10
    foreach ($n in 'err', 'out') {
      $f = "$logs\prod-worker.$n.log"
      if ((Test-Path $f) -and (Get-Item $f).Length -gt 0) { Move-Item $f ("$logs\prod-worker.$n." + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log') -Force }
      Get-ChildItem "$logs\prod-worker.$n.*.log" -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -Skip 10 | Remove-Item -Force
    }
    $w = Start-Process "$root\venv\Scripts\python.exe" -ArgumentList '-m', 'app.worker' -WorkingDirectory "$repo\server\AIserver" `
      -PassThru -WindowStyle Hidden -RedirectStandardOutput "$logs\prod-worker.out.log" -RedirectStandardError "$logs\prod-worker.err.log"
  }
  $null = $w.Handle   # without this, ExitCode is empty after WaitForExit ("worker exited ()", 2026-11-12)
  $wd = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    "$PSScriptRoot\gk-prod-watchdog.ps1", $w.Id, $stopFree, 2.5, $log, $flag
  $script:ids.worker = $w.Id; $script:ids.watchdog = $wd.Id
  $script:ids | ConvertTo-Json | Set-Content "$logs\prod-worker.pids"
  $w
}

# Inside the window, wait until free RAM has stayed >= the floor for $sustainS. 'ok' or 'window-closed'.
function Wait-ForRam {
  $since = $null
  while ($true) {
    if (-not (Inside $env:WORKER_WINDOW)) { return 'window-closed' }
    if ((FreeGB) -ge $resumeFree) {
      if (-not $since) { $since = Get-Date }
      if (((Get-Date) - $since).TotalSeconds -ge $sustainS) { return 'ok' }
    } else { $since = $null }
    Start-Sleep -Seconds $pollS
  }
}

# The share password stays in THIS process only (the worker never sees it): kept so the shares can be reconnected
# after a drop (2026-11-18: gk lost the share 02:18-02:26 and nothing reconnected).
$smbPw = $env:SMB_PASSWORD
Remove-Item env:SMB_PASSWORD -ErrorAction SilentlyContinue

function Open-Tunnel {
  # MySQL forward-only key (the same restricted key gk's e2e runner uses: forwards to 127.0.0.1:3306, nothing else;
  # the production DB is reached with the production DB user from prod-worker.env)
  if ($script:tun -and -not $script:tun.HasExited) { return $true }
  $script:tun = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @('-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=30', '-o', 'IdentitiesOnly=yes', '-i', "$env:USERPROFILE\.ssh\id_sw_tunnel", '-L', '127.0.0.1:33066:127.0.0.1:3306', "unkno@$srv")
  $script:ids.tunnel = $script:tun.Id
  $t = Get-Date
  while (-not (Test-NetConnection 127.0.0.1 -Port 33066 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    if ($script:tun.HasExited -or ((Get-Date) - $t).TotalSeconds -gt 20) { Log 'DB tunnel did not open'; return $false }
    Start-Sleep 1
  }
  $true
}
function Connect-Shares([switch]$Fresh) {
  foreach ($s in 'SafeWatchRec', 'SafeWatchClips') {
    if ($Fresh) { net use "\\$srv\$s" /delete /y 2>&1 | Out-Null }
    $out = net use "\\$srv\$s" $smbPw "/user:$env:SMB_USER" /persistent:no 2>&1
    if ($LASTEXITCODE -ne 0 -and "$out" -notmatch 'already') { Log "net use \\$srv\$s failed: $out"; return $false }
  }
  $true
}

try {
  if (-not $Test) {
    if (-not (Open-Tunnel)) { exit 2 }
    if (-not (Connect-Shares)) { exit 3 }
    Log "tunnel pid $($tun.Id) up, production shares connected; worker window $env:WORKER_WINDOW"
  } else { Log "TEST run (fake worker, no tunnel/shares); window $env:WORKER_WINDOW; stop<$stopFree GB, resume>=$resumeFree GB for $sustainS s" }

  $resumes = 0; $crashes = 0
  # 2026-11-18 (vf rebooted: the DB was gone ~1 h and 20 x 60 s ran out in 20 min): count only CONSECUTIVE quick
  # crashes (a run of >= 10 min resets it), back off 60 s -> 120 -> ... -> 600 s, give up after 60 in a row (~9 h)
  $maxCrashes = if ($env:SW_MAX_CRASH_RESTARTS) { [int]$env:SW_MAX_CRASH_RESTARTS } else { 60 }
  $crashPause = if ($env:SW_CRASH_PAUSE_S) { [int]$env:SW_CRASH_PAUSE_S } else { 60 }
  $maxPause = if ($env:SW_CRASH_PAUSE_MAX_S) { [int]$env:SW_CRASH_PAUSE_MAX_S } else { 600 }
  $healthyS = if ($env:SW_HEALTHY_RUN_S) { [int]$env:SW_HEALTHY_RUN_S } else { 600 }
  Remove-Item $flag -ErrorAction SilentlyContinue
  while ($true) {
    $runStart = Get-Date
    $w = Start-Worker
    $w.WaitForExit()
    if (((Get-Date) - $runStart).TotalSeconds -ge $healthyS) { $crashes = 0 }
    Start-Sleep 2   # let the watchdog finish writing its marker/log line
    Log "worker exited ($($w.ExitCode))"
    if (-not (Test-Path $flag)) {
      # 2026-11-18: a crash (non-zero exit: share dropped, DB lost, hung scan = 4) is restarted inside the window with
      # fresh share connections and a re-opened tunnel, capped; a clean exit (0 = window closed) is not.
      if ($w.ExitCode -eq 0) { break }
      if (-not (Inside $env:WORKER_WINDOW)) { Log 'crash at the end of the window: not restarted'; break }
      if ($crashes -ge $maxCrashes) { Log "giving up: $crashes crash restarts already"; break }
      $crashes++
      $pause = [int][Math]::Min($maxPause, $crashPause * [Math]::Pow(2, $crashes - 1))
      Log "worker crashed ($($w.ExitCode)); reconnecting and restarting in $pause s ($crashes/$maxCrashes in a row)"
      Start-Sleep $pause
      if (-not $Test) {
        if (-not (Open-Tunnel)) { Log 'tunnel did not reopen; trying again after the next pause' }
        [void](Connect-Shares -Fresh)
      }
      continue
    }
    $why = (Get-Content $flag -Raw).Trim(); Remove-Item $flag -ErrorAction SilentlyContinue
    if ($resumes -ge $maxResumes) { Log "giving up for tonight: $resumes resumes already (last stop: $why)"; break }
    Log ("stopped for RAM ($why); waiting for >= {0} GB free held {1} s, inside the window" -f $resumeFree, $sustainS)
    if ((Wait-ForRam) -ne 'ok') { Log 'window closed while waiting for RAM; done for tonight'; break }
    $resumes++
    Log ("resumed after RAM stop ({0}/{1}), {2:N1} GB free" -f $resumes, $maxResumes, (FreeGB))
  }
} finally {
  if ($ids.watchdog) { Stop-Process -Id $ids.watchdog -Force -ErrorAction SilentlyContinue }
  if (-not $Test) {
    if ($tun -and -not $tun.HasExited) { Stop-Process -Id $tun.Id -Force }
    foreach ($s in 'SafeWatchRec', 'SafeWatchClips') { net use "\\$srv\$s" /delete /y 2>&1 | Out-Null }
  }
  Remove-Item "$logs\prod-worker.pids" -ErrorAction SilentlyContinue
  Log $(if ($Test) { 'test run done' } else { 'tunnel closed, shares disconnected' })
}
