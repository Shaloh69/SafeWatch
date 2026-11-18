# SECOND production worker ON the SafeWatch server (owner 2026-11-18: "move some of the frame processing there 50/50").
# 2026-11-19 (owner: "dynamic"): SHARED queue with gk's worker (JOB_QUEUE=shared): both take the newest job of any
# camera, so this faster PC does more. -Cameras = the folders it SCANS ('' = all, the default: local disk). It reads recordings from its own
# disk (no SMB) and writes clips straight into the production clips folder. Below-normal priority (the production API,
# dashboards and EngiRent share this PC). Every action that changes the PC is production (P2: a yes each).
#   vf-worker.ps1 setup      Python 3.12 (relocatable NuGet build) + venv + requirements, under D:\SafeWatchWorker
#   vf-worker.ps1 env        write D:\SafeWatchProd\server\AIserver\.env (DB from the production API's .env; never printed)
#   vf-worker.ps1 install    NSSM service SafeWatchWorker (Manual start; -AutoStart = at boot)
#   vf-worker.ps1 start | stop | status | remove
param([ValidateSet('setup', 'env', 'install', 'start', 'stop', 'status', 'remove')][string]$Action = 'status',
      [string]$Cameras = '', [ValidateSet('shared', 'own')][string]$Queue = 'shared', [int]$Threads = 6, [switch]$AutoStart)
$base = 'D:\SafeWatchWorker'; $prod = 'D:\SafeWatchProd'; $ai = "$prod\server\AIserver"
$py = "$base\py312\python.exe"; $venvPy = "$base\venv\Scripts\python.exe"
$nssm = 'D:\SafeWatchData\bin\nssm.exe'; $svc = 'SafeWatchWorker'; $logs = 'D:\SafeWatchData\logs\prod'
$models = "$base\models"; $insight = "$base\insightface"

switch ($Action) {
  'setup' {
    New-Item -ItemType Directory -Force $base, "$base\tmp", "$base\logs", $models, $insight | Out-Null
    if (-not (Test-Path $py)) { & powershell -NoProfile -ExecutionPolicy Bypass -File "$prod\deploy\dev-hosts\kiosk-setup.ps1" nuget -Root $base }
    if (-not (Test-Path $py)) { 'python setup failed'; exit 2 }
    if (-not (Test-Path $venvPy)) { & $py -m venv "$base\venv" }
    $log = "$base\logs\setup-venv.log"
    # long (several minutes): detached via WMI so it survives this ssh session; poll the log for "EXIT"
    $cmd = "cmd /c `"set PIP_CACHE_DIR=$base\pip-cache&& set TEMP=$base\tmp&& set TMP=$base\tmp&& `"$venvPy`" -m pip install --upgrade pip > `"$log`" 2>&1 && `"$venvPy`" -m pip install -r `"$ai\requirements-cpu.txt`" >> `"$log`" 2>&1 & echo EXIT %errorlevel% >> `"$log`"`""
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
    "venv install started (pid $($r.ProcessId)); log $log. Models still needed: $models\ppe_openvino_model and $insight\models\buffalo_l (copy from gk)."
  }
  'env' {
    $api = Get-Content "$prod\server\APIserver\.env"
    function V($k) { (($api | Where-Object { $_ -like "$k=*" }) -replace "^$k=", '').Trim() }
    if ((V 'DB_NAME') -ne 'safewatch') { 'refused: the production API .env is not on the production DB'; exit 6 }
    @(
      '# production worker #2 on the SafeWatch server (vf-worker.ps1 env). Secrets: never commit (gitignored).'
      'DB_HOST=127.0.0.1'; "DB_PORT=$(V 'DB_PORT')"; "DB_USER=$(V 'DB_USER')"; "DB_PASSWORD=$(V 'DB_PASSWORD')"; 'DB_NAME=safewatch'
      'RECORDINGS_DIR=D:\SafeWatchData\media\recordings'; "CLIPS_DIR=$(V 'CLIPS_DIR')"
      'APP_TZ=Asia/Manila'; 'PPE_BACKEND=openvino'; "OPENVINO_MODEL_DIR=$models\ppe_openvino_model"; "MODEL_PATH=$models\ppe.pt"
      "INSIGHTFACE_ROOT=$insight"; "OV_THREADS=$Threads"; 'PROCESS_FPS=5'; 'WORKER_WINDOW=06:00-06:00'
      "WORKER_CAMERAS=$Cameras"; "JOB_QUEUE=$Queue"; 'WORKER_ID=vf-desktop-vf3d79q'
    ) | Set-Content "$ai\.env" -Encoding ascii
    "wrote $ai\.env (scans cameras $(if ($Cameras) { $Cameras } else { 'all' }), queue $Queue, $Threads threads)"
  }
  'install' {
    foreach ($p in $venvPy, "$ai\.env", "$models\ppe_openvino_model", "$insight\models\buffalo_l") { if (-not (Test-Path $p)) { "missing: $p"; exit 3 } }
    if (-not (Get-Service $svc -ErrorAction SilentlyContinue)) { & $nssm install $svc $venvPy | Out-Null }
    & $nssm set $svc Application $venvPy | Out-Null
    & $nssm set $svc AppParameters '-m app.worker' | Out-Null
    & $nssm set $svc AppDirectory $ai | Out-Null
    & $nssm set $svc AppPriority BELOW_NORMAL_PRIORITY_CLASS | Out-Null
    & $nssm set $svc AppStdout "$logs\worker.out.log" | Out-Null
    & $nssm set $svc AppStderr "$logs\worker.err.log" | Out-Null
    & $nssm set $svc AppRotateFiles 1 | Out-Null
    & $nssm set $svc AppRotateBytes 10485760 | Out-Null
    & $nssm set $svc AppExit Default Restart | Out-Null          # a crash restarts it (after AppRestartDelay)
    & $nssm set $svc AppRestartDelay 60000 | Out-Null
    & $nssm set $svc Start $(if ($AutoStart) { 'SERVICE_AUTO_START' } else { 'SERVICE_DEMAND_START' }) | Out-Null
    "installed $svc ($(if ($AutoStart) { 'auto' } else { 'manual' }) start)"
  }
  'start' { Start-Service $svc; Start-Sleep 20; Get-Service $svc | ForEach-Object { "$($_.Name) $($_.Status)" } }
  'stop' { Stop-Service $svc -ErrorAction SilentlyContinue; Get-Service $svc -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) $($_.Status)" } }
  'status' {
    "python: $(Test-Path $py) venv: $(Test-Path $venvPy) env: $(Test-Path "$ai\.env") models: $(Test-Path "$models\ppe_openvino_model") insightface: $(Test-Path "$insight\models\buffalo_l")"
    Get-Service $svc -ErrorAction SilentlyContinue | ForEach-Object { "service: $($_.Status), $($_.StartType)" }
    if (Test-Path "$logs\worker.err.log") { Get-Content "$logs\worker.err.log" -Tail 4 }
  }
  'remove' { Stop-Service $svc -ErrorAction SilentlyContinue; & $nssm remove $svc confirm; "removed $svc (venv/models in $base stay; delete the folder to undo fully)" }
}
