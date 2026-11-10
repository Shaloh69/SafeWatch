# SafeWatch dev pieces on THIS host, read-only. Called by `node tools/dev-hosts.mjs status`.
$os = Get-CimInstance Win32_OperatingSystem
"free RAM {0:N1} GB of {1:N1}" -f ($os.FreePhysicalMemory * 1KB / 1GB), ($os.TotalVisibleMemorySize * 1KB / 1GB)
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
"checkout $repo @ " + (git -C $repo rev-parse --short HEAD)
Get-ScheduledTask -TaskName 'SafeWatchDev*' -ErrorAction SilentlyContinue | ForEach-Object { "task $($_.TaskName): $($_.State)" }
foreach ($p in 3001, 32000, 32002) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) {
    $ws = (Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue).WorkingSet64
    "port ${p}: pid $($c.OwningProcess) on $($c.LocalAddress), {0:N0} MB" -f ($ws / 1MB)
  }
}
