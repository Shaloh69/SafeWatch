# Writes the PRODUCTION .env files for D:\SafeWatchProd from D:\SafeWatchData\secrets\mysql.env.
# Prints key names only, never values. Existing files are kept (keys are not rotated on a re-run);
# pass -Force to rewrite them (this rotates JWT_SECRET: every logged-in user is signed out).
param([string]$Root = 'D:\SafeWatchProd', [switch]$Force)
$ErrorActionPreference = 'Stop'
$s = @{}
Get-Content D:\SafeWatchData\secrets\mysql.env | ForEach-Object { if ($_ -match '^([A-Z_]+)=(.*)$') { $s[$Matches[1]] = $Matches[2] } }
function Rand([int]$n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
$utf8 = New-Object System.Text.UTF8Encoding $false
New-Item -ItemType Directory -Force D:\SafeWatchData\media\prod\clips, D:\SafeWatchData\media\recordings | Out-Null

$apiEnv = "$Root\server\APIserver\.env"
if ((Test-Path $apiEnv) -and -not $Force) { "kept $apiEnv" } else {
  $api = @"
SAFEWATCH_ENV=production
HOST=127.0.0.1
PORT=4001
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=$($s.PROD_DB_USER)
DB_PASSWORD=$($s.PROD_DB_PASSWORD)
DB_NAME=$($s.PROD_DB_NAME)
JWT_SECRET=$(Rand 48)
JWT_EXPIRES_IN=8h
AI_SERVER_URL=http://127.0.0.1:8000
INTERNAL_API_KEY=$(Rand 32)
MEDIAMTX_API_URL=http://127.0.0.1:9997
MEDIAMTX_RECORD_ROOT=D:\SafeWatchData\media\recordings
TRUST_CF_CONNECTING_IP=1
CLIPS_DIR=D:\SafeWatchData\media\prod\clips
"@
  [IO.File]::WriteAllText($apiEnv, $api + "`r`n", $utf8); "wrote $apiEnv"   # trailing newline: later appends stay on their own line
}
# Same-origin API: the front proxy (proxy.js) serves /api and /socket.io next to each dashboard.
foreach ($p in @(@('adminConsole', 'SafeWatch Admin Console'), @('teacherPortal', 'SafeWatch Teacher Portal'))) {
  $f = "$Root\client\$($p[0])\.env.production.local"
  [IO.File]::WriteAllText($f, "NEXT_PUBLIC_API_URL=`nNEXT_PUBLIC_APP_NAME=$($p[1])`nNEXT_PUBLIC_MEDIA_URL=`n", $utf8); "wrote $f"
}
'API .env keys:'; Get-Content $apiEnv | ForEach-Object { '  ' + ($_ -split '=')[0] }
