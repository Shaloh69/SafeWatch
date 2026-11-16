# camera-relay-pc/install.ps1: set up the PC relay for one camera (run on the relay PC, as the user who stays logged in).
#
#   .\install.ps1 -ListDevices                         camera names ffmpeg sees (use one as SOURCE=dshow:<name>)
#   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env -Check     can this PC reach the server's MediaMTX?
#   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env            register + start the relay (logon task)
#   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env -Undo      stop + remove it
#
# Why a logon task and not a Windows service: USB cameras (DirectShow) are only reliably visible inside the logged-in
# user's session; a service runs in session 0. So this PC must stay logged in (auto-login, no sleep).
param([string]$EnvFile, [switch]$ListDevices, [switch]$Check, [switch]$Undo)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

function Read-Env([string]$path) {
  $h = @{}
  foreach ($line in Get-Content $path) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $k, $v = $line -split '=', 2; $h[$k.Trim()] = $v.Trim()
  }
  $h
}
function Find-FF($cfg) {
  $ff = if ($cfg -and $cfg.FFMPEG) { $cfg.FFMPEG } else { (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source }
  if (-not $ff) { throw 'ffmpeg not found. Install it: winget install Gyan.FFmpeg  (then open a NEW PowerShell window)' }
  $ff
}

if ($ListDevices) {
  $ff = Find-FF $null
  # ffmpeg prints the device list on stderr and then fails on the dummy input: that failure is expected
  $out = & cmd /c "`"$ff`" -hide_banner -list_devices true -f dshow -i dummy 2>&1"
  $out | Where-Object { $_ -match '"' -and $_ -notmatch 'Alternative name' }
  'Use the name in quotes: SOURCE=dshow:<that name>   (video devices only)'
  exit 0
}

if (-not $EnvFile) { throw 'give -EnvFile <path to camera-N.env> (or -ListDevices)' }
$EnvFile = (Resolve-Path $EnvFile).Path
$cfg = Read-Env $EnvFile
if ($cfg.CAMERA_ID -notmatch '^\d+$') { throw "CAMERA_ID missing or not a number in $EnvFile" }
$task = "SafeWatchRelay-camera-$($cfg.CAMERA_ID)"

if ($Undo) {
  if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $task -Confirm:$false
    "removed $task"
  } else { "$task not installed" }
  # the task's ffmpeg child is not stopped by Stop-ScheduledTask: stop only OUR ffmpeg (its command line has our target)
  Get-CimInstance Win32_Process -Filter "Name LIKE 'ffmpeg%.exe'" |
    Where-Object { $_.CommandLine -match "/camera_$($cfg.CAMERA_ID)(\s|`"|$)" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force; "stopped ffmpeg pid $($_.ProcessId)" }
  exit 0
}

$port = if ($cfg.MEDIA_SERVER_PORT) { [int]$cfg.MEDIA_SERVER_PORT } else { 8554 }
$ok = Test-NetConnection $cfg.MEDIA_SERVER_HOST -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue
"MediaMTX $($cfg.MEDIA_SERVER_HOST):$port reachable: $ok"
$ff = Find-FF $cfg; "ffmpeg: $ff"
if ($Check) { exit ([int](-not $ok)) }
if (-not $ok) { throw 'the server MediaMTX is not reachable: is Tailscale up on this PC, and is MEDIA_SERVER_HOST the server tailnet IP?' }

$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$act = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$here\relay.ps1`" -EnvFile `"$EnvFile`""
$trg = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)   # not USERDOMAIN: WORKGROUP over ssh
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
Register-ScheduledTask -TaskName $task -Action $act -Trigger $trg -Settings $set -Force | Out-Null
Start-ScheduledTask -TaskName $task
"installed + started $task (runs at every logon of $env:USERNAME). Log: $(Split-Path $EnvFile)\logs\camera-$($cfg.CAMERA_ID).log"
