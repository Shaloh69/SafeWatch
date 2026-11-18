# PRODUCTION services on the server PC (idempotent). Needs an elevated shell (the admin SSH login is).
#   API :4001, Admin :4100, Teacher :4102 (all three bound for the proxy), front proxy (public
#   127.0.0.1:8080 + tailnet :4080), MediaMTX (RTSP :8554, API 127.0.0.1:9997), Cloudflare Quick Tunnel.
# Each runs under NSSM as LocalSystem, restarts on exit; logs in D:\SafeWatchData\logs\prod.
# Start type is MANUAL by default: production is not run during development (user, 2026-11-09). Pass -AutoStart
# (with -Action install) only when going live, so the services start at boot. 2026-11-18 (owner yes, after an
# accidental reboot left production down): production on vf is AUTO-START now, so re-install WITH -AutoStart.
# Boot order: the API depends on MySQL84 + SafeWatchMediaMTX (nssm DependOnService), its recorder state needs both.
# Firewall: only 4080 (Admin Console) and 8554 (Pi relay) are opened, and only to Tailscale (100.64.0.0/10).
param([string]$Root = 'D:\SafeWatchProd', [ValidateSet('install', 'start', 'stop', 'status', 'remove', 'public-admin-on', 'public-admin-off')][string]$Action = 'status', [switch]$AutoStart)
$ErrorActionPreference = 'Stop'
$bin = 'D:\SafeWatchData\bin'; $logs = 'D:\SafeWatchData\logs\prod'
$nssm = "$bin\nssm.exe"
$mtxVersion = 'v1.21.3'
$mtx = "D:\SafeWatchData\mediamtx\$mtxVersion\mediamtx.exe"
$node = (Get-Command node).Source
$cloudflared = (Get-Command cloudflared).Source
$svcs = [ordered]@{
  SafeWatchAPI      = @{ exe = $node; args = 'src\index.js'; dir = "$Root\server\APIserver"; log = 'api' }
  SafeWatchAdmin    = @{ exe = $node; args = 'node_modules\next\dist\bin\next start -p 4100 -H 127.0.0.1'; dir = "$Root\client\adminConsole"; log = 'admin' }
  SafeWatchTeacher  = @{ exe = $node; args = 'node_modules\next\dist\bin\next start -p 4102 -H 127.0.0.1'; dir = "$Root\client\teacherPortal"; log = 'teacher' }
  SafeWatchProxy    = @{ exe = $node; args = "`"$Root\deploy\server-pc\proxy.js`""; dir = "$Root\deploy\server-pc"; log = 'proxy' }
  SafeWatchMediaMTX = @{ exe = $mtx; args = "`"$Root\deploy\server-pc\mediamtx.yml`""; dir = (Split-Path $mtx); log = 'mediamtx' }
  SafeWatchTunnel   = @{ exe = $cloudflared; args = 'tunnel --no-autoupdate --url http://127.0.0.1:8080'; dir = 'D:\SafeWatchData'; log = 'tunnel' }
}

function Ensure-Tools {
  New-Item -ItemType Directory -Force $bin, $logs | Out-Null
  if (-not (Test-Path $nssm)) {
    $zip = "$env:TEMP\nssm.zip"
    Invoke-WebRequest 'https://nssm.cc/release/nssm-2.24.zip' -OutFile $zip -UseBasicParsing
    Expand-Archive $zip "$env:TEMP\nssm" -Force
    Copy-Item "$env:TEMP\nssm\nssm-2.24\win64\nssm.exe" $nssm
    Remove-Item $zip, "$env:TEMP\nssm" -Recurse -Force
    "installed $nssm"
  }
  if (-not (Test-Path $mtx)) {
    $zip = "$env:TEMP\mediamtx.zip"
    Invoke-WebRequest "https://github.com/bluenviron/mediamtx/releases/download/$mtxVersion/mediamtx_${mtxVersion}_windows_amd64.zip" -OutFile $zip -UseBasicParsing
    New-Item -ItemType Directory -Force (Split-Path $mtx) | Out-Null
    Expand-Archive $zip (Split-Path $mtx) -Force
    Remove-Item $zip -Force
    "installed $mtx"
  }
}

function Install-All {
  Ensure-Tools
  foreach ($name in $svcs.Keys) {
    $s = $svcs[$name]
    if (-not (Get-Service $name -ErrorAction SilentlyContinue)) { & $nssm install $name $s.exe | Out-Null }
    & $nssm set $name Application $s.exe | Out-Null
    & $nssm set $name AppParameters $s.args | Out-Null
    & $nssm set $name AppDirectory $s.dir | Out-Null
    & $nssm set $name AppEnvironmentExtra 'NODE_ENV=production' | Out-Null
    & $nssm set $name AppStdout "$logs\$($s.log).log" | Out-Null
    & $nssm set $name AppStderr "$logs\$($s.log).log" | Out-Null
    & $nssm set $name AppRotateFiles 1 | Out-Null
    & $nssm set $name AppRotateOnline 1 | Out-Null
    & $nssm set $name AppRotateBytes 10485760 | Out-Null
    & $nssm set $name AppExit Default Restart | Out-Null
    & $nssm set $name AppRestartDelay 5000 | Out-Null
    & $nssm set $name Start $(if ($AutoStart) { 'SERVICE_AUTO_START' } else { 'SERVICE_DEMAND_START' }) | Out-Null
    & $nssm set $name DisplayName "SafeWatch $($s.log) (production)" | Out-Null
    "configured $name"
  }
  $rule = 'SafeWatch prod (Tailscale only)'
  if (-not (Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort 4080, 8554 -RemoteAddress 100.64.0.0/10 -Action Allow -Profile Any | Out-Null
    "firewall rule added: $rule"
  }
}

# Public Admin Console URL (owner, 2026-11-13: "also put admin on Cloudflare" for the test period). A SECOND Quick Tunnel
# to the proxy's public-admin listener (127.0.0.1:8081). Kept OUT of $svcs: start/stop/update never touch it, so its URL
# survives deploys. Turn it off when testing ends (public-admin-off removes the service). URL: prod-url.ps1.
$adminTunnel = 'SafeWatchTunnelAdmin'
function Public-Admin-On {
  Ensure-Tools
  if (-not (Get-Service $adminTunnel -ErrorAction SilentlyContinue)) { & $nssm install $adminTunnel $cloudflared | Out-Null }
  & $nssm set $adminTunnel Application $cloudflared | Out-Null
  & $nssm set $adminTunnel AppParameters 'tunnel --no-autoupdate --url http://127.0.0.1:8081' | Out-Null
  & $nssm set $adminTunnel AppDirectory 'D:\SafeWatchData' | Out-Null
  & $nssm set $adminTunnel AppStdout "$logs\tunnel-admin.log" | Out-Null
  & $nssm set $adminTunnel AppStderr "$logs\tunnel-admin.log" | Out-Null
  & $nssm set $adminTunnel AppRotateFiles 1 | Out-Null
  & $nssm set $adminTunnel AppRotateOnline 1 | Out-Null
  & $nssm set $adminTunnel AppRotateBytes 10485760 | Out-Null
  & $nssm set $adminTunnel AppExit Default Restart | Out-Null
  & $nssm set $adminTunnel AppRestartDelay 5000 | Out-Null
  & $nssm set $adminTunnel Start SERVICE_DEMAND_START | Out-Null
  & $nssm set $adminTunnel DisplayName 'SafeWatch tunnel-admin (production, TEMPORARY public admin)' | Out-Null
  Start-Service $adminTunnel; "started $adminTunnel (public admin URL: prod-url.ps1)"
}
function Public-Admin-Off {
  if (Get-Service $adminTunnel -ErrorAction SilentlyContinue) { & $nssm stop $adminTunnel | Out-Null; & $nssm remove $adminTunnel confirm | Out-Null; "removed $adminTunnel" }
  else { "$adminTunnel not installed" }
}

switch ($Action) {
  'public-admin-on'  { Public-Admin-On }
  'public-admin-off' { Public-Admin-Off }
  'install' { Install-All }
  'start'   { foreach ($n in $svcs.Keys) { Start-Service $n; "started $n" } }
  'stop'    { foreach ($n in @($svcs.Keys)[($svcs.Count - 1)..0]) { Stop-Service $n -ErrorAction SilentlyContinue; "stopped $n" } }
  'remove'  { foreach ($n in $svcs.Keys) { if (Get-Service $n -ErrorAction SilentlyContinue) { & $nssm stop $n | Out-Null; & $nssm remove $n confirm | Out-Null; "removed $n" } }
              Remove-NetFirewallRule -DisplayName 'SafeWatch prod (Tailscale only)' -ErrorAction SilentlyContinue }
}
Get-Service $svcs.Keys -ErrorAction SilentlyContinue | Select-Object Name, Status, StartType | Format-Table -AutoSize
