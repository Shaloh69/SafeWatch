# Prints the current public Quick Tunnel URL (it changes every time the SafeWatchTunnel service
# restarts) and saves it to D:\SafeWatchData\run\public-url.txt.
$log = 'D:\SafeWatchData\logs\prod\tunnel.log'
$m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches -ErrorAction SilentlyContinue | Select-Object -Last 1
if (-not $m) { 'no Quick Tunnel URL in the log yet'; exit 1 }
$url = $m.Matches[-1].Value
New-Item -ItemType Directory -Force D:\SafeWatchData\run | Out-Null
Set-Content -Path D:\SafeWatchData\run\public-url.txt -Value $url -Encoding ascii
$url
