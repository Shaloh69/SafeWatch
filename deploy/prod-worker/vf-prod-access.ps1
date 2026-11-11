# ONE-TIME, run by the OWNER on the SafeWatch server (desktop-vf3d79q), elevated. PRODUCTION (P2): what the production
# worker on gk (R-28: UniThrift server, nights) needs from this PC. Idempotent; prints what it did; never prints a
# password. Same pattern as deploy/dev-hosts/vf-dev-access.ps1 (Claude Code may not add accounts or shares here itself).
#   ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatch\deploy\prod-worker\vf-prod-access.ps1"
#   then: scp -3 unkno@100.73.32.85:D:/SafeWatchData/secrets/gk-prod-worker.env transfer@100.122.239.125:E:/SafeWatch/secrets/prod-worker.env
# Undo: same command with -Undo (shares, user, env file and the combined rule go; the dev kiosk-only rule comes back).
#
# It makes:
#  1. local user swprod (not an admin, random password in secrets\swprod.txt): the ONLY account for the two shares.
#     The dev account (swworker, on the kiosk) cannot open them; swprod cannot open the dev shares.
#  2. SafeWatchRec  = D:\SafeWatchData\media\recordings   READ  (MediaMTX's production recordings)
#     SafeWatchClips = D:\SafeWatchData\media\prod\clips   CHANGE (where the production API serves clips + crops from)
#  3. ONE firewall rule: SMB (TCP 445) blocked from the whole tailnet except the two worker PCs (kiosk 100.127.67.64,
#     gk 100.122.239.125). It REPLACES the dev kiosk-only rule (block beats allow, so gk would stay blocked by it) and
#     with it the 4 duplicate copies earlier runs left. 39 CIDRs = 100.64.0.0/10 minus exactly those two addresses
#     (python ipaddress, checked: covers 2^22-2 addresses). netsh only (the NetSecurity cmdlets are broken here).
#  4. secrets\gk-prod-worker.env from the production API's .env (refuses unless DB_NAME=safewatch): DB_USER,
#     DB_PASSWORD, DB_NAME, SMB_USER, SMB_PASSWORD, WORKER_WINDOW. The MySQL tunnel reuses gk's existing forward-only
#     key (127.0.0.1:3306 only); the production DB user is what separates production from dev.
param([switch]$Undo, [string]$Window = '19:00-06:00')
$ErrorActionPreference = 'Stop'
$secrets = 'D:\SafeWatchData\secrets'
$rec = 'D:\SafeWatchData\media\recordings'; $clips = 'D:\SafeWatchData\media\prod\clips'
$fwName = 'SafeWatch SMB - block tailnet except worker PCs'
$devNames = @('SafeWatch dev SMB - block tailnet except kiosk PC', 'SafeWatch dev SMB: block tailnet except the kiosk PC')
function Fw-Count($n) { @(netsh advfirewall firewall show rule name="$n" dir=in | Select-String '^Rule Name:').Count }
# netsh's delete fails on vf with "unrecoverable Windows Defender Firewall error (0x2)" for rules netsh itself shows
# (seen 2026-11-11 on the owner's run); the firewall COM API removes them. At most 10 passes, then report what is left.
function Fw-Delete($n) {
  $fw = New-Object -ComObject HNetCfg.FwPolicy2
  for ($i = 0; $i -lt 10 -and (Fw-Count $n) -gt 0; $i++) {
    $o = netsh advfirewall firewall delete rule name="$n" dir=in
    if ($LASTEXITCODE -eq 0) { "firewall: deleted '$n' (netsh)"; continue }
    try { $fw.Rules.Remove($n); "firewall: deleted one '$n' (COM; netsh: $(($o | Where-Object { $_ }) -join ' '))" }
    catch { "firewall: could not delete '$n': $($_.Exception.Message)"; break }
  }
}

if ($Undo) {
  Remove-SmbShare -Name SafeWatchRec -Force -ErrorAction SilentlyContinue
  Remove-SmbShare -Name SafeWatchClips -Force -ErrorAction SilentlyContinue; 'shares: removed'
  icacls $rec /remove swprod 2>&1 | Out-Null; icacls $clips /remove swprod 2>&1 | Out-Null
  Remove-LocalUser -Name swprod -ErrorAction SilentlyContinue; 'user swprod: removed'
  Remove-Item "$secrets\swprod.txt", "$secrets\gk-prod-worker.env" -ErrorAction SilentlyContinue
  Fw-Delete $fwName
  'firewall: re-creating the dev kiosk-only rule via vf-dev-access.ps1'
  & "$PSScriptRoot\..\dev-hosts\vf-dev-access.ps1"
  exit 0
}

# 1. swprod
if (-not (Get-LocalUser -Name swprod -ErrorAction SilentlyContinue)) {
  $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $b = New-Object byte[] 28; $rng.GetBytes($b)
  $pw = -join ($b | ForEach-Object { $chars[$_ % $chars.Length] })
  New-LocalUser -Name swprod -Password (ConvertTo-SecureString $pw -AsPlainText -Force) -PasswordNeverExpires `
    -UserMayNotChangePassword -Description 'SafeWatch prod worker SMB (prod-worker)' | Out-Null
  New-Item -ItemType Directory -Force $secrets | Out-Null
  Set-Content -Path "$secrets\swprod.txt" -Value $pw -Encoding ascii -NoNewline
  icacls "$secrets\swprod.txt" /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
  'user swprod: created (password in secrets\swprod.txt)'
} else { 'user swprod: present' }

# 2. shares (share + NTFS permission, swprod only)
New-Item -ItemType Directory -Force $rec, $clips | Out-Null
icacls $rec /grant 'swprod:(OI)(CI)RX' | Out-Null
icacls $clips /grant 'swprod:(OI)(CI)M' | Out-Null
if (-not (Get-SmbShare -Name SafeWatchRec -ErrorAction SilentlyContinue)) {
  New-SmbShare -Name SafeWatchRec -Path $rec -ReadAccess "$env:COMPUTERNAME\swprod" | Out-Null; 'share SafeWatchRec: created (read, swprod)'
} else { 'share SafeWatchRec: present' }
if (-not (Get-SmbShare -Name SafeWatchClips -ErrorAction SilentlyContinue)) {
  New-SmbShare -Name SafeWatchClips -Path $clips -ChangeAccess "$env:COMPUTERNAME\swprod" | Out-Null; 'share SafeWatchClips: created (change, swprod)'
} else { 'share SafeWatchClips: present' }

# 3. one combined SMB block rule (tailnet minus the kiosk PC and gk)
$notWorkers = @('100.64.0.0/11', '100.96.0.0/12', '100.112.0.0/13', '100.120.0.0/15', '100.122.0.0/17', '100.122.128.0/18',
  '100.122.192.0/19', '100.122.224.0/21', '100.122.232.0/22', '100.122.236.0/23', '100.122.238.0/24', '100.122.239.0/26',
  '100.122.239.64/27', '100.122.239.96/28', '100.122.239.112/29', '100.122.239.120/30', '100.122.239.124/32',
  '100.122.239.126/31', '100.122.239.128/25', '100.122.240.0/20', '100.123.0.0/16', '100.124.0.0/15', '100.126.0.0/16',
  '100.127.0.0/18', '100.127.64.0/23', '100.127.66.0/24', '100.127.67.0/26', '100.127.67.65/32', '100.127.67.66/31',
  '100.127.67.68/30', '100.127.67.72/29', '100.127.67.80/28', '100.127.67.96/27', '100.127.67.128/25', '100.127.68.0/22',
  '100.127.72.0/21', '100.127.80.0/20', '100.127.96.0/19', '100.127.128.0/17')
if ((Fw-Count $fwName) -ne 1) {
  Fw-Delete $fwName
  $out = netsh advfirewall firewall add rule name="$fwName" dir=in action=block protocol=TCP localport=445 profile=any remoteip=($notWorkers -join ',')
  if ($LASTEXITCODE -ne 0) { "firewall: netsh failed: $out"; exit 8 }
}
foreach ($n in $devNames) { Fw-Delete $n }   # only after the combined rule exists: SMB is never open in between
"firewall: '$fwName' x$(Fw-Count $fwName); dev kiosk-only copies left: $((Fw-Count $devNames[0]) + (Fw-Count $devNames[1]))"

# 4. env file for gk (production DB only)
$prod = @{}
Get-Content 'D:\SafeWatchProd\server\APIserver\.env' | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $prod[$k] = $v }
if ($prod.DB_NAME -ne 'safewatch') { "REFUSED: production .env DB_NAME is '$($prod.DB_NAME)', not safewatch"; exit 6 }
$envFile = @("DB_USER=$($prod.DB_USER)", "DB_PASSWORD=$($prod.DB_PASSWORD)", "DB_NAME=$($prod.DB_NAME)",
  "SMB_USER=$env:COMPUTERNAME\swprod", "SMB_PASSWORD=$(Get-Content "$secrets\swprod.txt" -Raw)", "WORKER_WINDOW=$Window")
Set-Content -Path "$secrets\gk-prod-worker.env" -Value $envFile -Encoding ascii
icacls "$secrets\gk-prod-worker.env" /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
"env file: $secrets\gk-prod-worker.env (DB_USER=$($prod.DB_USER), DB_NAME=$($prod.DB_NAME), WORKER_WINDOW=$Window)"
'done'
