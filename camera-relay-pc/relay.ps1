# camera-relay-pc/relay.ps1: the Windows PC stand-in for the Raspberry Pi relay (owner, 2026-11-17).
#
# Same job as raspi-camera-agent/relay.sh (R-14: relay only, no AI, no API key): push ONE camera continuously to the
# server PC's MediaMTX over Tailscale as rtsp://<MEDIA_SERVER_HOST>:8554/camera_<CAMERA_ID>. MediaMTX records it only
# inside class windows; the night worker turns the recordings into replays. One relay.ps1 process per camera.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File relay.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env
#
# SOURCE in the env file:
#   dshow:<device name>   a USB / UVC camera on this PC (PC webcam, a DJI camera in USB webcam mode). Encoded to
#                         H.264 here (libx264 veryfast, a keyframe every 2 s): this costs CPU on this PC.
#   rtsp://...            an IP camera. Copied, not re-encoded (exactly the Pi's relay.sh).
#   lavfi:<spec>          a test pattern (tests only), encoded like dshow.
# ffmpeg exiting (camera unplugged, network down, server restarted) is normal: this script logs the exit code and
# starts it again after a short wait that grows while it keeps failing (5 s .. 60 s).
param(
  [Parameter(Mandatory)][string]$EnvFile,
  [int]$MaxRuns = 0          # tests only: stop after this many ffmpeg runs (0 = forever)
)
$ErrorActionPreference = 'Stop'

function Read-Env([string]$path) {
  $h = @{}
  foreach ($line in Get-Content $path) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $k, $v = $line -split '=', 2
    $h[$k.Trim()] = $v.Trim()
  }
  $h
}

# Start-Process joins -ArgumentList with spaces and does NOT quote (PowerShell 5.1): quote anything with a space.
function Q([string]$a) { if ($a -match '[\s"]') { '"' + ($a -replace '"', '\"') + '"' } else { $a } }

$cfg = Read-Env $EnvFile
foreach ($k in 'CAMERA_ID', 'SOURCE', 'MEDIA_SERVER_HOST') { if (-not $cfg[$k]) { throw "$EnvFile has no $k" } }
if ($cfg.CAMERA_ID -notmatch '^\d+$') { throw "CAMERA_ID must be the camera's number in the Admin Console (got '$($cfg.CAMERA_ID)')" }
$port = if ($cfg.MEDIA_SERVER_PORT) { $cfg.MEDIA_SERVER_PORT } else { '8554' }
$bitrate = if ($cfg.BITRATE) { $cfg.BITRATE } else { '4M' }
$ff = if ($cfg.FFMPEG) { $cfg.FFMPEG } else { (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source }
if (-not $ff -or -not (Test-Path $ff)) { throw 'ffmpeg not found: install it (winget install Gyan.FFmpeg) or set FFMPEG= in the env file' }

$target = "rtsp://$($cfg.MEDIA_SERVER_HOST):$port/camera_$($cfg.CAMERA_ID)"
$src = $cfg.SOURCE
$a = @('-nostdin', '-hide_banner', '-loglevel', 'warning')
if ($src -match '^rtsp://') {
  # IP camera: stream copy; -timeout (10 s) makes a camera that stalls without closing exit ffmpeg, so we reconnect
  $a += @('-rtsp_transport', 'tcp', '-timeout', '10000000', '-i', $src, '-an', '-c:v', 'copy')
} else {
  if ($src -match '^dshow:(.+)$') {
    $a += @('-f', 'dshow', '-rtbufsize', '256M')
    # 4K/HD webcams give their large modes only as MJPEG (e.g. EMEET C60E: 1080p30/60 + 4K30 mjpeg only)
    if ($cfg.INPUT_CODEC) { $a += @('-vcodec', $cfg.INPUT_CODEC) }
    if ($cfg.VIDEO_SIZE) { $a += @('-video_size', $cfg.VIDEO_SIZE) }
    if ($cfg.FRAMERATE) { $a += @('-framerate', $cfg.FRAMERATE) }
    $a += @('-i', "video=$($Matches[1])")
  } elseif ($src -match '^lavfi:(.+)$') {
    $a += @('-re', '-f', 'lavfi', '-i', $Matches[1])
  } else { throw "SOURCE must start with dshow:, rtsp:// or lavfi: (got '$src')" }
  # H.264 the recorder and the worker read, a keyframe every 2 s (MediaMTX cuts segments on keyframes).
  # ENCODER=h264_qsv uses Intel Quick Sync (measured on the relay PC: 8% CPU vs 20% for libx264 at 1080p).
  $fps = if ($cfg.FRAMERATE) { [int][double]$cfg.FRAMERATE } else { 30 }
  if ($cfg.ENCODER -eq 'copy') {
    # the camera already sends H.264 (e.g. DJI Osmo Pocket 3 webcam mode, INPUT_CODEC=h264): pass it through, no encode
    $a += @('-an', '-c:v', 'copy')
  } elseif ($cfg.ENCODER -eq 'h264_qsv') {
    $a += @('-an', '-c:v', 'h264_qsv', '-preset', 'veryfast', '-g', [string](2 * $fps), '-b:v', $bitrate, '-maxrate', $bitrate, '-bufsize', $bitrate)
  } else {
    $a += @('-an', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p',
            '-force_key_frames', 'expr:gte(t,n_forced*2)', '-b:v', $bitrate, '-maxrate', $bitrate, '-bufsize', $bitrate)
  }
}
$dir = Split-Path -Parent (Resolve-Path $EnvFile)
$logDir = Join-Path $dir 'logs'; New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "camera-$($cfg.CAMERA_ID).log"
$errFile = Join-Path $logDir "camera-$($cfg.CAMERA_ID).ffmpeg.err"
# Stall watchdog (2026-11-17, seen twice in production): an ffmpeg started before the network was up (logon before
# Tailscale) or while the recorder was restarting blocked on its RTSP output for minutes, never publishing and never
# exiting. ffmpeg writes a progress block every 10 s; no new block for STALL_SECONDS = stuck -> stop it, restart.
$progFile = Join-Path $logDir "camera-$($cfg.CAMERA_ID).progress"
$stallS = if ($cfg.STALL_SECONDS) { [int]$cfg.STALL_SECONDS } else { 45 }
$a += @('-progress', $progFile, '-stats_period', '10')
$a += @('-f', 'rtsp', '-rtsp_transport', 'tcp', $target)
$argLine = ($a | ForEach-Object { Q $_ }) -join ' '
function Log([string]$m) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.1" -Force }
  Add-Content $log ("{0:yyyy-MM-ddTHH:mm:ss} {1}" -f (Get-Date), $m)
}

Log "relay start: camera_$($cfg.CAMERA_ID) <- $(if ($src -match '^rtsp://') { 'rtsp (copy)' } else { $src }) -> $target"
$runs = 0; $wait = 5
while ($true) {
  $runs++
  $t0 = Get-Date
  Remove-Item $progFile -ErrorAction SilentlyContinue
  $p = Start-Process $ff -ArgumentList $argLine -PassThru -WindowStyle Hidden -RedirectStandardError $errFile
  $null = $p.Handle   # PowerShell 5.1: without reading Handle first, ExitCode comes back empty
  while (-not $p.WaitForExit(5000)) {
    $last = if (Test-Path $progFile) { (Get-Item $progFile).LastWriteTime } else { $t0 }
    $idle = ((Get-Date) - $last).TotalSeconds
    if ($idle -gt $stallS) {
      Log "ffmpeg stalled: no progress for $([int]$idle) s (output not connected or camera stuck); stopping pid $($p.Id)"
      Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
      $null = $p.WaitForExit(10000)
      break
    }
  }
  $secs = [int]((Get-Date) - $t0).TotalSeconds
  $tail = (Get-Content $errFile -ErrorAction SilentlyContinue | Select-Object -Last 3) -join ' / '
  Log "ffmpeg exited ($($p.ExitCode)) after $secs s; run $runs. $tail"
  if ($MaxRuns -gt 0 -and $runs -ge $MaxRuns) { Log 'MaxRuns reached, stopping'; break }
  $wait = if ($secs -ge 60) { 5 } else { [Math]::Min(60, $wait * 2) }
  Log "restarting in $wait s"
  Start-Sleep $wait
}
