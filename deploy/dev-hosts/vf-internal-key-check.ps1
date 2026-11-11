# S-8 positive case, run ON vf so the dev INTERNAL_API_KEY never leaves it (cors-key-api.mjs covers the refusals from gk).
# Reads the key from the dev API's .env, posts one harmless relay event to the dev API, prints only the HTTP status.
#   node tools/dev-hosts.mjs on vf -- '& .\deploy\dev-hosts\vf-internal-key-check.ps1'
$envFile = 'D:\SafeWatch\server\APIserver\.env'
$key = (Get-Content $envFile | Where-Object { $_ -match '^INTERNAL_API_KEY=' }) -replace '^INTERNAL_API_KEY=', ''
if (-not $key) { 'no INTERNAL_API_KEY in the dev .env'; exit 2 }
$body = '{"event":"attendance:marked","payload":{"schedule_id":null,"probe":"s8"}}'
function Status($k) {
  try { (Invoke-WebRequest 'http://127.0.0.1:3001/api/internal/events' -Method Post -UseBasicParsing -TimeoutSec 15 `
      -ContentType 'application/json' -Body $body -Headers @{ 'x-internal-key' = $k }).StatusCode }
  catch { $_.Exception.Response.StatusCode.value__ }
}
"right key -> $(Status $key)"
"right key + 1 char -> $(Status ($key + 'x'))"
