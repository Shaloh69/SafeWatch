# vf-dev-media.ps1: a DEV MediaMTX on the server PC (2026-11-17, live view work). Same pinned binary as production,
# its own ports and folders, so the dev API drives and streams ITS OWN recorder (S-13 guard: MEDIAMTX_RECORD_ROOT):
#   RTSP :18554 (publish from the tailnet + localhost) · API 127.0.0.1:19997 · HLS 127.0.0.1:18888 · recordings in
#   D:\SafeWatchData\media\dev\recordings (kept 1 day). Production (:8554/:9997/:8888) is never touched.
#   powershell -File vf-dev-media.ps1 start|stop|status
# The dev API's .env needs: MEDIAMTX_API_URL=http://127.0.0.1:19997, MEDIAMTX_RECORD_ROOT=D:\SafeWatchData\media\dev\recordings,
# MEDIAMTX_HLS_URL=http://127.0.0.1:18888 (then restart the dev API).
param([ValidateSet('start', 'stop', 'status')][string]$Action = 'status')
$mtx = 'D:\SafeWatchData\mediamtx\v1.21.3\mediamtx.exe'
$run = 'D:\SafeWatchData\run'; $cfg = "$run\dev-mediamtx.yml"; $pidf = "$run\dev-mediamtx.pid"
$logs = 'D:\SafeWatchData\logs\dev'; $rec = 'D:/SafeWatchData/media/dev/recordings'
function Mine { if (Test-Path $pidf) { $p = Get-Process -Id ([int](Get-Content $pidf)) -ErrorAction SilentlyContinue; if ($p -and $p.Path -eq $mtx) { return $p } }; $null }

switch ($Action) {
  'status' {
    $p = Mine
    "dev mediamtx: $(if ($p) { "running pid $($p.Id)" } else { 'stopped' })"
    foreach ($port in 18554, 19997, 18888) { "  :$port listening: $([bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue))" }
  }
  'start' {
    if (Mine) { 'already running'; break }
    foreach ($port in 18554, 19997, 18888) { if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { "refused: port $port in use"; exit 4 } }
    New-Item -ItemType Directory -Force $run, $logs, ($rec -replace '/', '\') | Out-Null
    @"
logLevel: info
logDestinations: [file]
logFile: D:/SafeWatchData/logs/dev/dev-mediamtx.log
authMethod: internal
authInternalUsers:
  - user: any
    pass:
    ips: ['100.64.0.0/10']
    permissions:
      - action: publish
  - user: any
    pass:
    ips: ['127.0.0.1', '::1']
    permissions:
      - action: publish
      - action: read
      - action: playback
      - action: api
api: true
apiAddress: 127.0.0.1:19997
metrics: false
pprof: false
playback: false
rtsp: true
rtspAddress: :18554
rtspTransports: [tcp]
rtspEncryption: "no"
rtmp: false
hls: true
hlsAddress: 127.0.0.1:18888
hlsVariant: lowLatency
hlsPartDuration: 200ms
hlsAlwaysRemux: true
hlsSegmentCount: 7
hlsSegmentDuration: 1s
webrtc: false
srt: false
moq: false
pathDefaults:
  recordPath: $rec/%path/%Y-%m-%d_%H-%M-%S-%f
  recordFormat: fmp4
  recordSegmentDuration: 5m
  recordDeleteAfter: 1d
paths: {}
"@ | Set-Content $cfg -Encoding ascii
    # WMI, not Start-Process: a child of an ssh session dies when the session closes (same reason as dev-stack.ps1)
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = "`"$mtx`" `"$cfg`""; CurrentDirectory = (Split-Path $mtx) }
    if ($r.ReturnValue -ne 0) { "start failed (wmi rc $($r.ReturnValue))"; exit 5 }
    $p = Get-Process -Id $r.ProcessId
    try { $p.PriorityClass = 'BelowNormal' } catch {}
    $p.Id | Set-Content $pidf
    Start-Sleep 2
    "started dev mediamtx pid $($p.Id); api 127.0.0.1:19997 up: $([bool](Get-NetTCPConnection -LocalPort 19997 -State Listen -ErrorAction SilentlyContinue))"
  }
  'stop' {
    $p = Mine
    if ($p) { Stop-Process -Id $p.Id -Force; Remove-Item $pidf -ErrorAction SilentlyContinue; "stopped dev mediamtx pid $($p.Id)" } else { 'not running (nothing stopped)' }
  }
}
