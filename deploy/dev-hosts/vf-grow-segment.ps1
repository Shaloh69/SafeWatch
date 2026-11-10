# Watcher clock-skew probe, vf half (DEV recordings only): grows a fake segment in camera_99 by 1 KB a second for
# -Seconds, and after every write sets its mtime -SkewSeconds into the PAST, i.e. what a worker whose clock runs ahead
# of vf's sees over SMB. The kiosk half (kiosk-smb-probe.ps1) must not call it finished while it grows.
#   powershell -File vf-grow-segment.ps1 [-Seconds 60] [-SkewSeconds 120]     |     ... -Clean
param([int]$Seconds = 60, [int]$SkewSeconds = 120, [switch]$Clean)
$dir = 'D:\SafeWatchData\media\dev\recordings\camera_99'   # no cameras row 99: the dev worker never queues it
if ($Clean) { Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue; "removed $dir"; exit 0 }
New-Item -ItemType Directory -Force $dir | Out-Null
$f = Join-Path $dir ('{0:yyyy-MM-dd_HH-mm-ss}-000000.mp4' -f (Get-Date))
$chunk = New-Object byte[] 1024
"vf now {0:o}; writing $f for $Seconds s, mtime -$SkewSeconds s" -f (Get-Date)
for ($i = 0; $i -lt $Seconds; $i++) {
  $s = [IO.File]::Open($f, 'Append', 'Write', 'ReadWrite'); $s.Write($chunk, 0, 1024); $s.Close()
  (Get-Item $f).LastWriteTime = (Get-Date).AddSeconds(-$SkewSeconds)
  Start-Sleep 1
}
"vf stopped writing at {0:o}, size {1}" -f (Get-Date), (Get-Item $f).Length
