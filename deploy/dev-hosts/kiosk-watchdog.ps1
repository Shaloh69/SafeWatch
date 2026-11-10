# Watches ONE worker PID on the kiosk PC (started by kiosk-worker-run.ps1) and exits with it. The live UniThrift
# kiosk owns this machine: stop the worker past 2.5 GB working set, or when free RAM drops below 3 GB.
param([int]$workerPid)
while ($p = Get-Process -Id $workerPid -ErrorAction SilentlyContinue) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
  $ws = $p.WorkingSet64 / 1GB
  if ($ws -gt 2.5 -or $free -lt 3) {
    Stop-Process -Id $workerPid -Force
    Add-Content C:\SafeWatch\logs\worker.log ("{0:s} [watchdog] stopped worker {1}: {2:N2} GB used, {3:N1} GB free" -f (Get-Date), $workerPid, $ws, $free)
    exit 0
  }
  Start-Sleep 15
}
