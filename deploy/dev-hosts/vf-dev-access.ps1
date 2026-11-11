# ONE-TIME, run by the OWNER on the SafeWatch server (desktop-vf3d79q), elevated. Every privileged change the
# dev-hosts layout (R-30, R-31) needs on this PC, in one reviewable place. Idempotent; prints what it did; never prints
# a password. Run:   ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatch\deploy\dev-hosts\vf-dev-access.ps1"
# Undo:              same command with  -Undo
param([switch]$Undo)
$ErrorActionPreference = 'Stop'
$auth = 'C:\ProgramData\ssh\administrators_authorized_keys'
$secrets = 'D:\SafeWatchData\secrets'
$rec = 'D:\SafeWatchData\media\dev\recordings'; $clips = 'D:\SafeWatchData\media\dev\clips'
$fwName = 'SafeWatch dev SMB - block tailnet except kiosk PC'
# `restrict` alone does NOT stop a key from running a command: on 2026-11-10 the tunnel key ran `hostname` here as
# unkno (an admin). A forced command closes that: `ssh -N` opens no session so forwarding still works, and any command
# runs the forced one instead. Lines whose options differ are REPLACED on re-run.
$tunnelOpts = 'command="cmd /c echo SafeWatch dev: tunnel only",restrict,port-forwarding,permitopen="127.0.0.1:3306"'
$keys = @(
  # UniThrift server e2e runner: may ONLY forward to MySQL on this PC's loopback.
  "$tunnelOpts ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEhHmT/jDhipaU39Do+nFeS10cDKEaKARUTjKot3wcur sw-dev-gk-tunnel",
  # UniThrift server e2e runner: may ONLY run D:\SafeWatchData\run\vf-remote.ps1 (whitelist: restart-api, one suite).
  'command="powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatchData\run\vf-remote.ps1",restrict ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDuFAw5rLd/fLEBHzrO7pRH2tqoTpAoKHLL1Ft7m+s0P sw-dev-gk-ctl',
  # Kiosk PC offline worker: may ONLY forward to MySQL on this PC's loopback.
  "$tunnelOpts ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAq05EVAB+Sn6o58KybR8axONYbMVmnQjJGJX7TpEBjZ sw-dev-kiosk-tunnel"
)
$fwNames = @($fwName, 'SafeWatch dev SMB: block tailnet except the kiosk PC')   # the second: an earlier run's name
# The NetSecurity cmdlets are broken on this PC (New-NetFirewallRule creates the rule, then errors reading it back;
# Get-NetFirewallRule lists nothing), so the firewall part uses netsh only.
function Fw-Count($n) { @(netsh advfirewall firewall show rule name="$n" dir=in | Select-String '^Rule Name:').Count }
# netsh's delete fails on vf with "(0x2)" for rules it shows (2026-11-11); fall back to the firewall COM API.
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
  $kept = Get-Content $auth | Where-Object { $_ -notmatch 'sw-dev-(gk-tunnel|gk-ctl|kiosk-tunnel)$' }
  Set-Content -Path $auth -Value $kept -Encoding ascii; 'keys: removed the three sw-dev-* lines'
  Remove-SmbShare -Name SafeWatchDevRec -Force -ErrorAction SilentlyContinue
  Remove-SmbShare -Name SafeWatchDevClips -Force -ErrorAction SilentlyContinue; 'shares: removed'
  foreach ($n in $fwNames) { Fw-Delete $n }; 'firewall: rules removed'
  Remove-LocalUser -Name swworker -ErrorAction SilentlyContinue; 'user swworker: removed'
  Remove-Item "$secrets\swworker.txt" -ErrorAction SilentlyContinue
  exit 0
}

# 1. Restricted SSH keys (the file's ACL stays Administrators + SYSTEM; Add-Content keeps it).
$cur = @(Get-Content $auth)
foreach ($l in $keys) {
  $k = ($l -split ' ')[-2]; $label = ($l -split ' ')[-1]
  $old = @($cur | Where-Object { $_ -match [regex]::Escape($k) })
  if ($old.Count -eq 1 -and $old[0] -eq $l) { "key present: $label"; continue }
  $cur = @($cur | Where-Object { $_ -notmatch [regex]::Escape($k) }) + $l
  Set-Content -Path $auth -Value $cur -Encoding ascii
  "key $(if ($old.Count) { 'REPLACED (options corrected)' } else { 'added' }): $label"
}

# 2. swworker: a plain local user (not an administrator), only for the two SMB shares. Random password, kept in
#    D:\SafeWatchData\secrets\swworker.txt (Administrators + SYSTEM only), never printed.
if (-not (Get-LocalUser -Name swworker -ErrorAction SilentlyContinue)) {
  $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $b = New-Object byte[] 28; $rng.GetBytes($b)
  $pw = -join ($b | ForEach-Object { $chars[$_ % $chars.Length] })
  New-LocalUser -Name swworker -Password (ConvertTo-SecureString $pw -AsPlainText -Force) -PasswordNeverExpires `
    -UserMayNotChangePassword -Description 'SafeWatch dev worker SMB (deploy/dev-hosts)' | Out-Null
  New-Item -ItemType Directory -Force $secrets | Out-Null
  Set-Content -Path "$secrets\swworker.txt" -Value $pw -Encoding ascii -NoNewline
  icacls "$secrets\swworker.txt" /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
  'user swworker: created (password in secrets\swworker.txt)'
} else { 'user swworker: present' }

# 3. Shares: recordings read-only, clips read-write, swworker only (share + NTFS).
New-Item -ItemType Directory -Force $rec, $clips | Out-Null
icacls $rec /grant 'swworker:(OI)(CI)RX' | Out-Null
icacls $clips /grant 'swworker:(OI)(CI)M' | Out-Null
if (-not (Get-SmbShare -Name SafeWatchDevRec -ErrorAction SilentlyContinue)) {
  New-SmbShare -Name SafeWatchDevRec -Path $rec -ReadAccess "$env:COMPUTERNAME\swworker" | Out-Null; 'share SafeWatchDevRec: created (read, swworker)'
} else { 'share SafeWatchDevRec: present' }
if (-not (Get-SmbShare -Name SafeWatchDevClips -ErrorAction SilentlyContinue)) {
  New-SmbShare -Name SafeWatchDevClips -Path $clips -ChangeAccess "$env:COMPUTERNAME\swworker" | Out-Null; 'share SafeWatchDevClips: created (change, swworker)'
} else { 'share SafeWatchDevClips: present' }

# 4. Tailscale's own Tailscale-In rule allows every port from the whole tailnet, so "kiosk only" needs a BLOCK rule
#    for every other tailnet address (block beats allow). Side effect: no other tailnet device reaches SMB on this PC.
#    The tailnet (100.64.0.0/10) minus exactly 100.127.67.64, as 22 CIDRs (python ipaddress.address_exclude; the dash-range
#    form failed here on 2026-11-10 with "The requested object could not be found"). Same shape as prod-services.ps1's
#    working rule (CIDR + -Profile Any); netsh as a fallback.
$notKiosk = @('100.64.0.0/11', '100.96.0.0/12', '100.112.0.0/13', '100.120.0.0/14', '100.124.0.0/15', '100.126.0.0/16',
  '100.127.0.0/18', '100.127.64.0/23', '100.127.66.0/24', '100.127.67.0/26', '100.127.67.65/32', '100.127.67.66/31',
  '100.127.67.68/30', '100.127.67.72/29', '100.127.67.80/28', '100.127.67.96/27', '100.127.67.128/25', '100.127.68.0/22',
  '100.127.72.0/21', '100.127.80.0/20', '100.127.96.0/19', '100.127.128.0/17')
if ((Fw-Count 'SafeWatch SMB - block tailnet except worker PCs') -ge 1) {
  # deploy/prod-worker/vf-prod-access.ps1 replaced this rule with one that also admits gk (R-28 production worker)
  foreach ($n in $fwNames) { Fw-Delete $n }; 'firewall: combined worker-PCs rule present (prod-worker); no dev rule needed'
}
elseif ((Fw-Count $fwName) -eq 1 -and (Fw-Count $fwNames[1]) -eq 0) { 'firewall: rule present (exactly one)' }
else {
  # Earlier runs left 3 copies (2 names); all were 445-only blocks excluding the kiosk. Normalise to exactly one.
  foreach ($n in $fwNames) { Fw-Delete $n }
  $out = netsh advfirewall firewall add rule name="$fwName" dir=in action=block protocol=TCP localport=445 profile=any remoteip=($notKiosk -join ',')
  if ($LASTEXITCODE -ne 0) { "firewall: netsh failed: $out"; exit 8 }
  "firewall: SMB blocked from the tailnet except 100.127.67.64 (kiosk PC); copies now: $(Fw-Count $fwName) + $(Fw-Count $fwNames[1])"
}

# 5. The two env files the guest PCs need, built from THIS PC's dev API settings (safewatch_dev only). They stay in
#    D:\SafeWatchData\secrets (Administrators + SYSTEM) until the owner copies them with scp -3 (README).
$dev = @{}
Get-Content 'D:\SafeWatch\server\APIserver\.env' | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $dev[$k] = $v }
if ($dev.DB_NAME -ne 'safewatch_dev') { "REFUSED: dev API .env points at '$($dev.DB_NAME)', not safewatch_dev"; exit 6 }
$ctl = 'ssh -n -o BatchMode=yes -o IdentitiesOnly=yes -i %USERPROFILE%\.ssh\id_sw_ctl unkno@100.73.32.85'   # -n: stdin closed (an open stdin pipe stalled the remote suite)
$gk = @('API=http://100.73.32.85:3001', 'ADMIN=http://127.0.0.1:32000', 'TEACHER=http://127.0.0.1:32002',
  'DB_HOST=127.0.0.1', 'DB_PORT=33063', "DB_USER=$($dev.DB_USER)", "DB_PASSWORD=$($dev.DB_PASSWORD)", "DB_NAME=$($dev.DB_NAME)",
  "API_RESTART_CMD=$ctl restart-api", "E2E_REMOTE_RUN=$ctl `"suite {file}`"", "MEDIA_FIXTURE_CMD=$ctl `"{op}`"")
$kiosk = @("DB_USER=$($dev.DB_USER)", "DB_PASSWORD=$($dev.DB_PASSWORD)", "DB_NAME=$($dev.DB_NAME)",
  "INTERNAL_API_KEY=$($dev.INTERNAL_API_KEY)", "SMB_USER=$env:COMPUTERNAME\swworker",
  "SMB_PASSWORD=$(Get-Content "$secrets\swworker.txt" -Raw)")
foreach ($f in @(@{ n = 'gk-e2e.env'; v = $gk }, @{ n = 'kiosk-worker.env'; v = $kiosk })) {
  Set-Content -Path "$secrets\$($f.n)" -Value $f.v -Encoding ascii
  icacls "$secrets\$($f.n)" /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
  "env file: $secrets\$($f.n) (DB_USER=$($dev.DB_USER), DB_NAME=$($dev.DB_NAME))"
}
'done'
