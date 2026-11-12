# Shared by gk-prod-worker.ps1 and gk-prod-worker-run.ps1 (dot-sourced). No side effects.
function FreeGB { (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB }
function Inside($w) {   # same rule as app/worker/nightwindow.py, APP_TZ Asia/Manila (UTC+8, no DST)
  if ($w -notmatch '^(\d\d):(\d\d)-(\d\d):(\d\d)$') { return $false }
  $now = [DateTime]::UtcNow.AddHours(8); $m = $now.Hour * 60 + $now.Minute
  $s = [int]$Matches[1] * 60 + [int]$Matches[2]; $e = [int]$Matches[3] * 60 + [int]$Matches[4]
  if ($s -eq $e) { return $true }; if ($s -lt $e) { return ($m -ge $s -and $m -lt $e) }; return ($m -ge $s -or $m -lt $e)
}
