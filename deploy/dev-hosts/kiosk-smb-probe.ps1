# Watcher clock-skew probe, kiosk half: mount vf's dev recordings share (swworker, from worker.env, never echoed), run
# smb_hold_probe.py on camera_99 while vf-grow-segment.ps1 writes there, unmount. Refuses while the worker runs.
param([int]$For = 120)
$root = 'C:\SafeWatch'; $srv = '100.73.32.85'; $share = "\\$srv\SafeWatchDevRec"
if (Test-Path "$root\logs\worker.pids") { 'refused: the worker is running (it owns the share mounts)'; exit 2 }
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$cfg = @{}
Get-Content "$root\secrets\worker.env" | Where-Object { $_ -match '^SMB_(USER|PASSWORD)=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $cfg[$k] = $v }
$out = net use $share $cfg.SMB_PASSWORD "/user:$($cfg.SMB_USER)" /persistent:no 2>&1
if ($LASTEXITCODE -ne 0 -and "$out" -notmatch 'already') { "net use failed: $out"; exit 3 }
try {
  $t = Get-Date
  while (-not (Test-Path "$share\camera_99")) { if (((Get-Date) - $t).TotalSeconds -gt 30) { 'camera_99 never appeared'; exit 4 }; Start-Sleep 1 }
  "kiosk now {0:o}" -f (Get-Date)
  & "$root\venv\Scripts\python.exe" "$root\dev\deploy\dev-hosts\smb_hold_probe.py" "$share\camera_99" --for $For
} finally { net use $share /delete /y 2>&1 | Out-Null }
