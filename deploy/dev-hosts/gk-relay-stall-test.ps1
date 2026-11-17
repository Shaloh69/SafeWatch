# gk-relay-stall-test.ps1: proves relay.ps1's stall watchdog (2026-11-17) without a camera. Dev checkout, 127.0.0.1 only,
# below-normal, our own pids only, everything under E:\SafeWatch\tmp\relaystall.
#   A) healthy: lavfi -> relay.ps1 -> local MediaMTX (production's binary): segments recorded, NO "stalled" in 60 s
#   B) stall:   lavfi -> relay.ps1 -> a TCP listener that accepts and never answers (the RTSP handshake blocks, like the
#               relay PC's ffmpeg that started before Tailscale): the watchdog must log "stalled" and restart (MaxRuns 2)
$ErrorActionPreference = 'Stop'
$root = 'E:\SafeWatch'; $t = "$root\tmp\relaystall"; $mtx = "$root\tools\mediamtx.exe"; $dev = "$root\dev"
$ff = (Get-ChildItem "$root\venv\Lib\site-packages\imageio_ffmpeg\binaries" -Filter 'ffmpeg*.exe')[0].FullName
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
foreach ($port in 18554, 18600) { if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { "refused: $port in use"; exit 4 } }
Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$t\rec", "$t\a", "$t\b" | Out-Null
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
  camera_95: {record: true}
"@ | Set-Content "$t\mediamtx.yml" -Encoding ascii
"CAMERA_ID=95`nSOURCE=lavfi:testsrc2=size=1280x720:rate=15`nMEDIA_SERVER_HOST=127.0.0.1`nMEDIA_SERVER_PORT=18554`nBITRATE=2M`nSTALL_SECONDS=20`nFFMPEG=$ff" | Set-Content "$t\a\camera-95.env" -Encoding ascii
"CAMERA_ID=94`nSOURCE=lavfi:testsrc2=size=1280x720:rate=15`nMEDIA_SERVER_HOST=127.0.0.1`nMEDIA_SERVER_PORT=18600`nBITRATE=2M`nSTALL_SECONDS=20`nFFMPEG=$ff" | Set-Content "$t\b\camera-94.env" -Encoding ascii
# the silent "server": accepts connections, never writes a byte
@'
$l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 18600); $l.Start(); $held = @()
while ($true) { if ($l.Pending()) { $held += $l.AcceptTcpClient() } ; Start-Sleep -Milliseconds 200 }
'@ | Set-Content "$t\silent.ps1" -Encoding ascii

$procs = @()
function Kids($ppid) { Get-CimInstance Win32_Process -Filter "ParentProcessId = $ppid" | Where-Object Name -like 'ffmpeg*.exe' }
function Low($p) { try { $p.PriorityClass = 'BelowNormal' } catch {} }
try {
  $procs += ($m = Start-Process $mtx -ArgumentList "`"$t\mediamtx.yml`"" -PassThru -WindowStyle Hidden -RedirectStandardError "$t\mtx.err" -RedirectStandardOutput "$t\mtx.out"); Low $m
  $procs += ($s = Start-Process $ps -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$t\silent.ps1`"" -PassThru -WindowStyle Hidden); Low $s
  Start-Sleep 3
  $procs += ($ra = Start-Process $ps -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$dev\camera-relay-pc\relay.ps1`" -EnvFile `"$t\a\camera-95.env`" -MaxRuns 1"); Low $ra
  $procs += ($rb = Start-Process $ps -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$dev\camera-relay-pc\relay.ps1`" -EnvFile `"$t\b\camera-94.env`" -MaxRuns 2"); Low $rb
  $w = [Diagnostics.Stopwatch]::StartNew()
  while ($w.Elapsed.TotalSeconds -lt 75 -and -not $rb.HasExited) { Start-Sleep 3 }
  "B relay exited by itself after MaxRuns: $($rb.HasExited) at $([int]$w.Elapsed.TotalSeconds) s"
  "--- B log (stall case):"; Get-Content "$t\b\logs\camera-94.log"
  "--- A log (healthy, 75+ s): "; Get-Content "$t\a\logs\camera-95.log"
  "A stalled lines: " + @(Select-String -Path "$t\a\logs\camera-95.log" -SimpleMatch 'stalled').Count
  "A progress file updates: " + (Test-Path "$t\a\logs\camera-95.progress")
  $segs = @(Get-ChildItem "$t\rec\camera_95" -Filter *.mp4 -ErrorAction SilentlyContinue)
  "A segments: $($segs.Count)"
} finally {
  foreach ($p in $procs) { Kids $p.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  $procs | ForEach-Object { if (-not $_.HasExited) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 1
  'left running from this test: ' + @($procs | Where-Object { -not $_.HasExited }).Count
  Remove-Item "$t\rec" -Recurse -Force -ErrorAction SilentlyContinue
}
