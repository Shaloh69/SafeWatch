# Pi relay (R-14) proven against a REAL MediaMTX v1.21.3, on the kiosk, localhost only, below-normal, all temporary:
#   source  = ffmpeg test pattern published to rtsp://127.0.0.1:18554/src   (stands in for the camera)
#   relay   = ffmpeg with EXACTLY relay.sh's arguments: src -> camera_98    (stands in for the Pi)
#   checks  = MediaMTX records camera_98 in 10 s fmp4 segments whose names the worker's segments.parse_start reads;
#             after the source dies, how long the relay takes to exit (systemd restarts it).
# Nothing is published beyond 127.0.0.1; everything is removed after. Usage: kiosk-relay-test.ps1 [-Seconds 40]
param([int]$Seconds = 40)
$root = 'C:\SafeWatch'; $t = "$root\tmp\relaytest"; $mtx = "$root\tools\mediamtx.exe"
$ff = (Get-ChildItem "$root\venv\Lib\site-packages\imageio_ffmpeg\binaries" -Filter 'ffmpeg*.exe')[0].FullName
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
Remove-Item -Recurse -Force $t -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force "$t\rec" | Out-Null
$rec = ($t -replace '\\', '/') + '/rec/%path/%Y-%m-%d_%H-%M-%S-%f'
@"
logLevel: warn
authMethod: internal
authInternalUsers:
  - user: any
    pass:
    ips: ['127.0.0.1', '::1']
    permissions: [{action: publish}, {action: read}]
api: false
rtspAddress: 127.0.0.1:18554
rtspTransports: [tcp]
rtmp: false
hls: false
webrtc: false
srt: false
moq: false
playback: false
pathDefaults:
  recordPath: $rec
  recordFormat: fmp4
  recordSegmentDuration: 10s
paths:
  src: {}
  camera_98: {record: true}
"@ | Set-Content "$t\mediamtx.yml" -Encoding ascii
$procs = @()
try {
  $m = Start-Process $mtx -ArgumentList "$t\mediamtx.yml" -PassThru -WindowStyle Hidden -RedirectStandardError "$t\mtx.err" -RedirectStandardOutput "$t\mtx.out"; $procs += $m
  Start-Sleep 2
  $src = Start-Process $ff -PassThru -WindowStyle Hidden -RedirectStandardError "$t\src.err" -ArgumentList @('-nostdin', '-loglevel', 'error', '-re',
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=15', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '30',
    '-f', 'rtsp', '-rtsp_transport', 'tcp', 'rtsp://127.0.0.1:18554/src'); $procs += $src
  Start-Sleep 3
  # relay.sh, verbatim arguments (RTSP_URL = the source, MEDIA_SERVER_HOST = 127.0.0.1, CAMERA_ID = 98)
  $relay = Start-Process $ff -PassThru -WindowStyle Hidden -RedirectStandardError "$t\relay.err" -ArgumentList @('-nostdin', '-loglevel', 'warning',
    '-rtsp_transport', 'tcp', '-timeout', '10000000', '-i', 'rtsp://127.0.0.1:18554/src', '-c', 'copy',
    '-f', 'rtsp', 'rtsp://127.0.0.1:18554/camera_98'); $procs += $relay
  Start-Sleep $Seconds
  "relay alive after $Seconds s: $(-not $relay.HasExited)"
  $segs = Get-ChildItem "$t\rec\camera_98" -Filter *.mp4 -ErrorAction SilentlyContinue | Sort-Object Name
  "camera_98 segments: $($segs.Count) -> " + (($segs | ForEach-Object { '{0} {1} KB' -f $_.Name, [int]($_.Length / 1KB) }) -join ' | ')
  $names = ($segs | ForEach-Object Name) -join ','
  & "$root\venv\Scripts\python.exe" -c "import sys; sys.path.insert(0, r'$root\dev\server\AIserver'); from app.worker import segments as S; n=[x for x in '$names'.split(',') if x]; print('parse_start:', [str(S.parse_start(x)) for x in n]); print('all parsed:', bool(n) and all(S.parse_start(x) for x in n))"
  Stop-Process -Id $src.Id -Force
  $w = [Diagnostics.Stopwatch]::StartNew()
  while (-not $relay.HasExited -and $w.Elapsed.TotalSeconds -lt 30) { Start-Sleep -Milliseconds 250 }
  "source killed -> relay exited: $($relay.HasExited) after {0:N1} s (exit code {1})" -f $w.Elapsed.TotalSeconds, $(if ($relay.HasExited) { $relay.ExitCode } else { '-' })
  "relay stderr: " + ((Get-Content "$t\relay.err" -ErrorAction SilentlyContinue | Select-Object -Last 2) -join ' / ')
} finally {
  foreach ($p in $procs) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 1
  Remove-Item -Recurse -Force $t -ErrorAction SilentlyContinue
}
