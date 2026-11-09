# PRODUCTION DB init on the server PC: schema.sql into the EMPTY `safewatch` DB as sw_prod, then one
# admin account. Refuses to apply the schema if `safewatch` already has tables. The admin password is
# generated here and written only to D:\SafeWatchData\secrets\prod-admin.txt (inherits Admins+SYSTEM).
# schema.sql already contains every migration in server/database/migrations (those are upgrades only).
param([Parameter(Mandatory)][string]$AdminEmail, [string]$AdminName = 'SafeWatch Admin', [string]$Root = 'D:\SafeWatchProd')
$ErrorActionPreference = 'Stop'
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
$s = @{}; Get-Content D:\SafeWatchData\secrets\mysql.env | ForEach-Object { if ($_ -match '^([A-Z_]+)=(.*)$') { $s[$Matches[1]] = $Matches[2] } }
$utf8 = New-Object System.Text.UTF8Encoding $false
$cnf = Join-Path $env:TEMP 'swprod.cnf'
[IO.File]::WriteAllText($cnf, "[client]`nuser=$($s.PROD_DB_USER)`npassword=$($s.PROD_DB_PASSWORD)`nhost=127.0.0.1`nport=3306`ndefault-character-set=utf8mb4`n", $utf8)
$tmp = Join-Path $env:TEMP 'schema-prod.sql'
try {
  $n = [int](& $mysql "--defaults-extra-file=$cnf" $s.PROD_DB_NAME -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()")
  if ($n -gt 0) { "$($s.PROD_DB_NAME) already has $n tables: schema NOT applied" }
  else {
    $schema = [IO.File]::ReadAllText("$Root\server\database\schema.sql") -replace '(?im)^\s*CREATE DATABASE[^;]*;', '' -replace '(?im)^\s*USE\s+\w+\s*;', ''
    [IO.File]::WriteAllText($tmp, $schema, $utf8)
    & $mysql "--defaults-extra-file=$cnf" $s.PROD_DB_NAME -e ("source " + $tmp.Replace([char]92, [char]47))
    if ($LASTEXITCODE -ne 0) { throw "schema.sql failed (exit $LASTEXITCODE)" }
    $n = [int](& $mysql "--defaults-extra-file=$cnf" $s.PROD_DB_NAME -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()")
    "schema applied: $n tables in $($s.PROD_DB_NAME)"
  }
} finally { Remove-Item $cnf, $tmp -Force -ErrorAction SilentlyContinue }

$secret = 'D:\SafeWatchData\secrets\prod-admin.txt'
$alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$pw = -join ($b | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
$env:NEW_ADMIN_EMAIL = $AdminEmail; $env:NEW_ADMIN_NAME = $AdminName; $env:NEW_ADMIN_PASSWORD = $pw
$out = & node "$Root\deploy\server-pc\create-admin.js" 2>&1
$code = $LASTEXITCODE
Remove-Item Env:NEW_ADMIN_PASSWORD
$out
if ($code -eq 0 -and ($out -join ' ') -match 'created') {
  [IO.File]::WriteAllText($secret, "SafeWatch production admin (created $(Get-Date -Format s))`nemail=$AdminEmail`npassword=$pw`n", $utf8)
  "password saved to $secret (not printed)"
}
