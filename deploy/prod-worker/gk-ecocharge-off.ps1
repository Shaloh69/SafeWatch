# Owner's request (2026-11-17): stop + disable EcoCharge on gk to free RAM for the SafeWatch night worker.
# Exact names only. KEEPS EcoChargeDockerGuard (it repairs the SHARED Docker engine: UniThrift + EngiRent DBs) and
# Docker itself. State before is saved for eco-on.ps1 (undo).
$ErrorActionPreference = 'Continue'
$state = 'E:\SafeWatch\logs\ecocharge-off-20261117.json'
$tasks = 'EcoChargeAdminConsole', 'EcoChargeAIServer', 'EcoChargeAPI', 'EcoChargeBackup', 'EcoChargeKioskWeb', 'EcoChargeLogRotate',
         'EcoChargeMySQLUp', 'EcoChargeTrain', 'EcoChargeTrainResume', 'EcoChargeTunnelAdmin', 'EcoChargeTunnelAI',
         'EcoChargeTunnelAPI', 'EcoChargeTunnelKiosk', 'EcoChargeTunnelWeb', 'EcoChargeWatchdog', 'EcoChargeWeb'
function FreeGB { [Math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1) }
"free RAM before: $(FreeGB) GB"

$before = [ordered]@{
  tasks   = @($tasks | ForEach-Object { $t = Get-ScheduledTask -TaskName $_ -TaskPath '\' -ErrorAction SilentlyContinue; if ($t) { @{ name = $_; state = "$($t.State)" } } })
  service = (Get-CimInstance Win32_Service -Filter "Name='EcoChargeAI'" | ForEach-Object { @{ state = $_.State; start = $_.StartMode } })
  mysql   = @{ running = ((docker inspect -f '{{.State.Running}}' ecocharge-mysql 2>$null) -eq 'true'); restart = (docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' ecocharge-mysql 2>$null) }
}
$before | ConvertTo-Json -Depth 4 | Set-Content $state -Encoding utf8
"saved before-state to $state"

# 1. disable first (the watchdog and the .bat loops must not bring anything back), then stop
foreach ($t in $before.tasks) {
  Disable-ScheduledTask -TaskName $t.name -TaskPath '\' | Out-Null
  if ($t.state -eq 'Running') { Stop-ScheduledTask -TaskName $t.name -TaskPath '\' }
  "task $($t.name): was $($t.state) -> $((Get-ScheduledTask -TaskName $t.name -TaskPath '\').State)"
}
# 2. the paused NSSM service
Set-Service -Name EcoChargeAI -StartupType Disabled
& 'C:\NSSD\nssm-2.24-101-g897c7ad\win64\nssm.exe' stop EcoChargeAI 2>&1 | Out-Null
$s = Get-CimInstance Win32_Service -Filter "Name='EcoChargeAI'"; "service EcoChargeAI: $($s.State), $($s.StartMode)"

# 3. whatever is left of the tree: roots = command line / path under D:\EcoCharge, plus descendants (never by name)
Start-Sleep 3
function Tree {
  $all = Get-CimInstance Win32_Process
  $set = New-Object 'System.Collections.Generic.HashSet[int]'; $q = New-Object 'System.Collections.Generic.Queue[int]'
  $all | Where-Object { ($_.CommandLine -and $_.CommandLine.IndexOf('D:\EcoCharge', [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
                        ($_.ExecutablePath -and $_.ExecutablePath.StartsWith('D:\EcoCharge', [StringComparison]::OrdinalIgnoreCase)) } |
    ForEach-Object { if ($set.Add([int]$_.ProcessId)) { $q.Enqueue([int]$_.ProcessId) } }
  while ($q.Count) { $p = $q.Dequeue(); $all | Where-Object { $_.ParentProcessId -eq $p } | ForEach-Object { if ($set.Add([int]$_.ProcessId)) { $q.Enqueue([int]$_.ProcessId) } } }
  [void]$set.Remove($PID)
  $all | Where-Object { $set.Contains([int]$_.ProcessId) }
}
$left = @(Tree)
"tree processes still alive after the task stops: $($left.Count)"
$left | Sort-Object ProcessId -Descending | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 2
"tree processes alive now: $(@(Tree).Count)"

# 4. EcoCharge's MySQL container only (Docker and the other projects' containers stay up)
docker stop ecocharge-mysql | Out-Null
"ecocharge-mysql running: $(docker inspect -f '{{.State.Running}}' ecocharge-mysql) (restart policy $($before.mysql.restart): stays stopped)"

# 5. after
Start-Sleep 5
"ports 30010-30014 still listening: " + ((Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 30010..30014 } | ForEach-Object LocalPort) -join ', ')
'other containers: ' + ((docker ps --format '{{.Names}}={{.Status}}') -join ' | ')
"EcoChargeDockerGuard (kept): $((Get-ScheduledTask -TaskName EcoChargeDockerGuard).State)"
"free RAM after: $(FreeGB) GB"
