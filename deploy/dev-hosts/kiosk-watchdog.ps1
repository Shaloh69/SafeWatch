# Watches ONE worker PID on the kiosk PC (started by kiosk-worker-run.ps1) and exits with it. The live UniThrift
# kiosk owns this machine: stop the worker past 2.5 GB working set, or when free RAM drops below 3 GB.
param([int]$workerPid)
# The venv's python.exe is a LAUNCHER (~3 MB); the real interpreter is its child. Measure the pair (2026-11-11: the
# cap had been watching only the launcher). Child lookup is by ParentProcessId of OUR pid, never a name search.
function TreeWs($id) {
  $sum = (Get-Process -Id $id -ErrorAction SilentlyContinue).WorkingSet64
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object { $sum += (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).WorkingSet64 }
  $sum
}
while ($p = Get-Process -Id $workerPid -ErrorAction SilentlyContinue) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
  $ws = (TreeWs $workerPid) / 1GB
  if ($ws -gt 2.5 -or $free -lt 3) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$workerPid" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $workerPid -Force
    Add-Content C:\SafeWatch\logs\worker.log ("{0:s} [watchdog] stopped worker {1}: {2:N2} GB used, {3:N1} GB free" -f (Get-Date), $workerPid, $ws, $free)
    exit 0
  }
  Start-Sleep 15
}
