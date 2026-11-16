# relaypc-device-test.ps1: the REAL cameras on the relay PC through camera-relay-pc/relay.ps1 into a LOCAL MediaMTX
# (2026-11-17). Nothing leaves the PC: MediaMTX on 127.0.0.1:18554, recordings under C:\SafeWatchRelay\tmp (deleted
# after; only names, sizes and ffprobe facts are printed, never a frame). Every process is stopped by OUR pid.
#   .\relaypc-device-test.ps1 -Cameras 'EMEET SmartCam C60E 4K','Integrated Camera' [-Seconds 35] [-Encoder h264_qsv]
param([string[]]$Cameras = @('EMEET SmartCam C60E 4K'), [int]$Seconds = 35, [string]$Encoder = 'h264_qsv',
      [string]$Size = '1920x1080', [string]$Fps = '30', [string]$InputCodec = 'mjpeg')
$ErrorActionPreference = 'Stop'
$root = 'C:\SafeWatchRelay'; $t = "$root\tmp"; $mtx = "$root\tools\mediamtx.exe"; $ff = 'C:\ffmpeg\bin\ffmpeg.exe'
$fp = 'C:\ffmpeg\bin\ffprobe.exe'
if (Get-NetTCPConnection -LocalPort 18554 -State Listen -ErrorAction SilentlyContinue) { 'refused: 18554 in use'; exit 4 }
Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$t\rec", "$t\cfg" | Out-Null
$rec = "$t\rec" -replace '\\', '/'
$paths = ($Cameras | ForEach-Object -Begin { $i = 90 } -Process { $i++; "  camera_${i}: {record: true}" }) -join "`n"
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
$paths
"@ | Set-Content "$t\mediamtx.yml" -Encoding ascii

$procs = @()
function Kids($ppid) { Get-CimInstance Win32_Process -Filter "ParentProcessId = $ppid" | Where-Object Name -like 'ffmpeg*.exe' }
function Cpu { (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime }
try {
  $m = Start-Process $mtx -ArgumentList "`"$t\mediamtx.yml`"" -PassThru -WindowStyle Hidden -RedirectStandardError "$t\mtx.err" -RedirectStandardOutput "$t\mtx.out"; $procs += $m
  Start-Sleep 2
  $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $i = 90
  foreach ($c in $Cameras) {
    $i++
    @"
CAMERA_ID=$i
SOURCE=dshow:$c
MEDIA_SERVER_HOST=127.0.0.1
MEDIA_SERVER_PORT=18554
VIDEO_SIZE=$Size
FRAMERATE=$Fps
INPUT_CODEC=$InputCodec
ENCODER=$Encoder
BITRATE=4M
FFMPEG=$ff
"@ | Set-Content "$t\cfg\camera-$i.env" -Encoding ascii
    $procs += Start-Process $ps -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$root\relay.ps1`" -EnvFile `"$t\cfg\camera-$i.env`" -MaxRuns 1"
  }
  Start-Sleep 6
  $cpu = @(); $w = [Diagnostics.Stopwatch]::StartNew()
  while ($w.Elapsed.TotalSeconds -lt $Seconds) { $cpu += Cpu; Start-Sleep 3 }
  "CPU while relaying $($Cameras.Count) camera(s): avg $([int](($cpu | Measure-Object -Average).Average))%, max $(($cpu | Measure-Object -Maximum).Maximum)%"
  $i = 90
  foreach ($c in $Cameras) {
    $i++
    $segs = @(Get-ChildItem "$t\rec\camera_$i" -Filter *.mp4 -ErrorAction SilentlyContinue | Sort-Object Name)
    "camera_$i ($c): $($segs.Count) segments -> " + (($segs | ForEach-Object { '{0} {1} KB' -f $_.Name, [int]($_.Length / 1KB) }) -join ' | ')
    "  names match the worker pattern (YYYY-MM-DD_HH-MM-SS-ffffff.mp4): " + [bool](($segs | Where-Object { $_.Name -notmatch '^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d-\d{6}\.mp4$' }).Count -eq 0 -and $segs.Count)
    $full = $segs | Where-Object Length -gt 0 | Select-Object -First 1
    if ($full) { '  ffprobe: ' + ((& $fp -v error -select_streams v:0 -show_entries stream=codec_name,width,height,avg_frame_rate -of csv=p=0 $full.FullName) -join ' ') }
    '  relay log: ' + ((Get-Content "$t\cfg\logs\camera-$i.log" -ErrorAction SilentlyContinue) -join ' || ')
  }
} finally {
  foreach ($p in $procs) { Kids $p.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  $procs | ForEach-Object { if (-not $_.HasExited) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 1
  'left running from this test: ' + @($procs | Where-Object { -not $_.HasExited }).Count
  Remove-Item "$t\rec" -Recurse -Force -ErrorAction SilentlyContinue   # never keep camera footage
}
