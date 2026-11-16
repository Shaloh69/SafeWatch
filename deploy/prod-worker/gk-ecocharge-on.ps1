# UNDO of eco-off.ps1 (2026-11-17): bring EcoCharge back exactly as it was. Run on gk, elevated session (same as off).
$state = Get-Content 'E:\SafeWatch\logs\ecocharge-off-20261117.json' -Raw | ConvertFrom-Json
if ($state.mysql.running) { docker start ecocharge-mysql | Out-Null; "ecocharge-mysql started" }
foreach ($t in $state.tasks) {
  if ($t.state -ne 'Disabled') { Enable-ScheduledTask -TaskName $t.name -TaskPath '\' | Out-Null }
  if ($t.state -eq 'Running') { Start-ScheduledTask -TaskName $t.name -TaskPath '\' }
  "task $($t.name): $((Get-ScheduledTask -TaskName $t.name -TaskPath '\').State)"
}
$mode = @{ Auto = 'Automatic'; Manual = 'Manual'; Disabled = 'Disabled' }[$state.service.start]
Set-Service -Name EcoChargeAI -StartupType $mode
"service EcoChargeAI start type back to $mode (it was '$($state.service.state)'; start it with nssm only if you want it running)"
