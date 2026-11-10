# On-demand watchdog on the UniThrift server, started by gk-dash.ps1 and gone once our dashboards are. SafeWatch
# yields first: below 3.2 GB free RAM (UniThrift's own dev watchdog acts at 3 GB) it stops OUR dashboards, by the PID on
# our own ports only. It never touches anything else on this box.
$ports = 32000, 32002
while ($true) {
  $mine = $ports | ForEach-Object { (Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess } | Where-Object { $_ }
  if (-not $mine) { exit 0 }
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
  if ($free -lt 3.2) {
    foreach ($p in $mine) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    Add-Content E:\SafeWatch\logs\watchdog.log ("{0:s} stopped SafeWatch dashboards (pids {1}): {2:N1} GB free < 3.2" -f (Get-Date), ($mine -join ','), $free)
    exit 0
  }
  Start-Sleep 60
}
