# gk-pcrelay-test.ps1: proves camera-relay-pc/relay.ps1 without a camera (2026-11-17). Dev checkout only; everything
# lives in E:\SafeWatch\tmp\pcrelay, listens on 127.0.0.1 only, below-normal priority, and is stopped by OUR pids.
#   MediaMTX v1.21.3 (production's binary, TCP-only like production) on 127.0.0.1:18554, records camera_96 + camera_97
#   camera_97: relay.ps1 with SOURCE=lavfi (test pattern) = the ENCODE path a USB webcam / DJI webcam mode takes
#   camera_96: relay.ps1 with SOURCE=rtsp://.../src (an ffmpeg test source)  = the COPY path an IP camera takes
# Mid-run the camera_97 ffmpeg is killed (= camera unplugged): relay.ps1 must log the exit and start a second run.
param([int]$Seconds = 30)
$ErrorActionPreference = 'Stop'
$root = 'E:\SafeWatch'; $t = "$root\tmp\pcrelay"; $mtx = "$root\tools\mediamtx.exe"; $dev = "$root\dev"
$ff = (Get-ChildItem "$root\venv\Lib\site-packages\imageio_ffmpeg\binaries" -Filter 'ffmpeg*.exe')[0].FullName
. "$dev\deploy\prod-worker\gk-prod-common.ps1"
if ((FreeGB) -lt 4.5) { "refused: gk has $(FreeGB) GB free (< 4.5): yield to UniThrift"; exit 3 }
if (Get-NetTCPConnection -LocalPort 18554 -State Listen -ErrorAction SilentlyContinue) { 'refused: 18554 in use'; exit 4 }
if (-not (Test-Path $mtx)) { "missing $mtx"; exit 5 }
Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$t\rec", "$t\cfg" | Out-Null
$rec = "$t\rec" -replace '\\', '/'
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
  recordPath: $rec/%path/%Y-%m-%d_%H-%M-%S-%f
  recordFormat: fmp4
  recordSegmentDuration: 10s
paths:
  src: {}
  camera_96: {record: true}
  camera_97: {record: true}
"@ | Set-Content "$t\mediamtx.yml" -Encoding ascii
@"
CAMERA_ID=97
SOURCE=lavfi:testsrc2=size=1280x720:rate=15
MEDIA_SERVER_HOST=127.0.0.1
MEDIA_SERVER_PORT=18554
BITRATE=2M
FFMPEG=$ff
"@ | Set-Content "$t\cfg\camera-97.env" -Encoding ascii
@"
CAMERA_ID=96
SOURCE=rtsp://127.0.0.1:18554/src
MEDIA_SERVER_HOST=127.0.0.1
MEDIA_SERVER_PORT=18554
FFMPEG=$ff
"@ | Set-Content "$t\cfg\camera-96.env" -Encoding ascii

$procs = @()
function Low($p) { try { $p.PriorityClass = 'BelowNormal' } catch {} }
function Kids($ppid) { Get-CimInstance Win32_Process -Filter "ParentProcessId = $ppid" | Where-Object Name -like 'ffmpeg*.exe' }
try {
  $m = Start-Process $mtx -ArgumentList "`"$t\mediamtx.yml`"" -PassThru -WindowStyle Hidden -RedirectStandardError "$t\mtx.err" -RedirectStandardOutput "$t\mtx.out"; $procs += $m; Low $m
  Start-Sleep 2
  $src = Start-Process $ff -PassThru -WindowStyle Hidden -RedirectStandardError "$t\src.err" -ArgumentList ('-nostdin -loglevel error -re -f lavfi -i testsrc2=size=1280x720:rate=15 ' +
    '-c:v libx264 -preset ultrafast -tune zerolatency -g 30 -f rtsp -rtsp_transport tcp rtsp://127.0.0.1:18554/src'); $procs += $src; Low $src
  Start-Sleep 3
  $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $r97 = Start-Process $ps -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$dev\camera-relay-pc\relay.ps1`" -EnvFile `"$t\cfg\camera-97.env`" -MaxRuns 2"; $procs += $r97; Low $r97
  $r96 = Start-Process $ps -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$dev\camera-relay-pc\relay.ps1`" -EnvFile `"$t\cfg\camera-96.env`" -MaxRuns 2"; $procs += $r96; Low $r96
  Start-Sleep 4
  Kids $r97.Id | ForEach-Object { Low (Get-Process -Id $_.ProcessId) }; Kids $r96.Id | ForEach-Object { Low (Get-Process -Id $_.ProcessId) }
  Start-Sleep ($Seconds - 4)
  $k = Kids $r97.Id
  "camera_97 ffmpeg before kill: $($k.ProcessId) (cmd has libx264: $([bool]($k.CommandLine -match 'libx264')), rtsp_transport tcp on output: $([bool]($k.CommandLine -match 'rtsp_transport tcp rtsp://127.0.0.1:18554/camera_97')))"
  $k | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep 25
  $k2 = Kids $r97.Id
  "camera_97 second ffmpeg after the kill: $($k2.ProcessId)"
  Start-Sleep 12
  Stop-Process -Id $src.Id -Force     # the IP camera goes away: the copy relay must exit (and its 2nd run fail)
  Start-Sleep 30
  foreach ($c in 96, 97) {
    $segs = Get-ChildItem "$t\rec\camera_$c" -Filter *.mp4 -ErrorAction SilentlyContinue | Sort-Object Name
    "camera_$c segments: $($segs.Count) -> " + (($segs | ForEach-Object { '{0} {1} KB' -f $_.Name, [int]($_.Length / 1KB) }) -join ' | ')
    $names = ($segs | ForEach-Object Name) -join ','
    & "$root\venv\Scripts\python.exe" -c "import sys; sys.path.insert(0, r'$dev\server\AIserver'); from app.worker import segments as S; n=[x for x in '$names'.split(',') if x]; print('  all parsed by segments.parse_start:', bool(n) and all(S.parse_start(x) for x in n))"
  }
  foreach ($c in 97, 96) { "--- relay log camera_$c"; Get-Content "$t\cfg\logs\camera-$c.log" }
  "relay 97 exited by itself (MaxRuns): $($r97.HasExited); relay 96: $($r96.HasExited)"
} finally {
  foreach ($p in $procs) { Kids $p.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  $procs | ForEach-Object { if (-not $_.HasExited) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 1
  "left running from this test: " + (@($procs | Where-Object { -not $_.HasExited }).Count)
  Remove-Item "$t\rec" -Recurse -Force -ErrorAction SilentlyContinue
}
