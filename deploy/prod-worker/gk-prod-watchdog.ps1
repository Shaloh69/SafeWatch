# Watches the PRODUCTION worker on gk (a guest on the UniThrift server) and exits with it. We yield first: stop the
# worker past 2.5 GB working set or when free RAM drops below 3.2 GB (UniThrift's own dev watchdog acts at 3 GB).
# The stopped job goes back to the queue on the next start (jobs.requeue_stale). Children found by OUR pid only.
# 2026-11-13: on a stop it writes $flagFile (the reason), so gk-prod-worker-run.ps1 can RESUME inside the window once
# free RAM is back (both nights before, a stop at 23:50 / 01:00 ended the night's processing).
param([int]$workerPid, [double]$stopFreeGB = 3.2, [double]$maxWsGB = 2.5,
  [string]$logFile = 'E:\SafeWatch\logs\prod-worker.log', [string]$flagFile = 'E:\SafeWatch\logs\prod-worker.ramstop')
. "$PSScriptRoot\gk-prod-common.ps1"   # FreeGB
function TreeWs($id) {   # the venv python.exe is a launcher; the real interpreter is its child
  $sum = (Get-Process -Id $id -ErrorAction SilentlyContinue).WorkingSet64
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object { $sum += (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).WorkingSet64 }
  $sum
}
while ($p = Get-Process -Id $workerPid -ErrorAction SilentlyContinue) {
  $free = FreeGB
  $ws = (TreeWs $workerPid) / 1GB
  if ($ws -gt $maxWsGB -or $free -lt $stopFreeGB) {
    $why = if ($ws -gt $maxWsGB) { 'worker-memory' } else { 'low-free-ram' }
    Set-Content $flagFile $why   # BEFORE the stop: the run script reads it when the worker exits
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$workerPid" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $workerPid -Force
    Add-Content $logFile ("{0:s} [watchdog] stopped worker {1} ({4}): {2:N2} GB used, {3:N1} GB free" -f (Get-Date), $workerPid, $ws, $free, $why)
    exit 0
  }
  Start-Sleep 15
}
