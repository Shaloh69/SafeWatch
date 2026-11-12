# Prints the current public Quick Tunnel URL (it changes every time the SafeWatchTunnel service
# restarts) and saves it to D:\SafeWatchData\run\public-url.txt.
$log = 'D:\SafeWatchData\logs\prod\tunnel.log'
$m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches -ErrorAction SilentlyContinue | Select-Object -Last 1
if (-not $m) { 'no Quick Tunnel URL in the log yet'; exit 1 }
$url = $m.Matches[-1].Value
New-Item -ItemType Directory -Force D:\SafeWatchData\run | Out-Null
Set-Content -Path D:\SafeWatchData\run\public-url.txt -Value $url -Encoding ascii
$url
# Public Admin Console URL, only while SafeWatchTunnelAdmin exists (prod-services.ps1 -Action public-admin-on).
$alog = 'D:\SafeWatchData\logs\prod\tunnel-admin.log'
if ((Get-Service SafeWatchTunnelAdmin -ErrorAction SilentlyContinue) -and (Test-Path $alog)) {
  $am = Select-String -Path $alog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches | Select-Object -Last 1
  if ($am) { "admin: $($am.Matches[-1].Value)" } else { 'admin: no URL in the log yet' }
}
