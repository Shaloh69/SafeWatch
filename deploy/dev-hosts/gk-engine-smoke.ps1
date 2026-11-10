# R-28 measurement on gk (UniThrift server, guest): the worker's REAL engines on a synthetic 1080p frame
# (engine_smoke.py: no DB, no shares, no student images), once per OV_THREADS value, below-normal, all on E:.
# Refuses below 4.5 GB free RAM (the worker takes ~1 GB; UniThrift's own watchdog acts at 3 GB).
#   gk-engine-smoke.ps1 [-Threads 2,4,6]
param([int[]]$Threads = @(2, 4, 6))
$root = 'E:\SafeWatch'; $py = "$root\venv\Scripts\python.exe"
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'    # children inherit it
$env:PPE_BACKEND = 'openvino'; $env:MODEL_PATH = "$root\models\ppe.pt"; $env:OPENVINO_MODEL_DIR = "$root\models\ppe_openvino_model"
$env:INSIGHTFACE_ROOT = "$root\insightface"; $env:TEMP = "$root\tmp"; $env:TMP = "$root\tmp"; $env:PYTHONUNBUFFERED = '1'
foreach ($n in $Threads) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
  if ($free -lt 4.5) { "stopped before OV_THREADS=$n`: {0:N1} GB free < 4.5 GB" -f $free; exit 4 }
  $cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
  $env:OV_THREADS = "$n"; $o = "$root\logs\engine-smoke-$n.out"
  $p = Start-Process $py -PassThru -Wait -WindowStyle Hidden -WorkingDirectory "$root\dev\server\AIserver" `
    -RedirectStandardOutput $o -RedirectStandardError "$o.err" -ArgumentList "$root\dev\deploy\dev-hosts\engine_smoke.py"
  "== OV_THREADS=$n (CPU before {0}%, free {1:N1} GB, exit {2})" -f $cpu, $free, $p.ExitCode
  Get-Content $o
  if ($p.ExitCode -ne 0) { Get-Content "$o.err" -Tail 5 }
}
