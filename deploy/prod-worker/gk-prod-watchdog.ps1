# Watches the PRODUCTION worker on gk (a guest on the UniThrift server) and exits with it. We yield first: stop the
# worker past 2.5 GB working set or when free RAM drops below 3.2 GB (UniThrift's own dev watchdog acts at 3 GB).
# The stopped job goes back to the queue on the next start (jobs.requeue_stale). Children found by OUR pid only.
param([int]$workerPid)
function TreeWs($id) {   # the venv python.exe is a launcher; the real interpreter is its child
  $sum = (Get-Process -Id $id -ErrorAction SilentlyContinue).WorkingSet64
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object { $sum += (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).WorkingSet64 }
  $sum
}
while ($p = Get-Process -Id $workerPid -ErrorAction SilentlyContinue) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
  $ws = (TreeWs $workerPid) / 1GB
  if ($ws -gt 2.5 -or $free -lt 3.2) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$workerPid" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $workerPid -Force
    Add-Content E:\SafeWatch\logs\prod-worker.log ("{0:s} [watchdog] stopped worker {1}: {2:N2} GB used, {3:N1} GB free" -f (Get-Date), $workerPid, $ws, $free)
    exit 0
  }
  Start-Sleep 15
}
