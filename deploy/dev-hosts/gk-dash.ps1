# SafeWatch dev dashboards on the UniThrift server (desktop-gklhcri), ON DEMAND: no scheduled tasks, nothing that
# survives a stop or a reboot. SafeWatch is a guest on this box (live EcoCharge + UniThrift + UniThrift dev).
#   gk-dash.ps1 start|stop|status admin|teacher|all
# Processes are created through WMI (they outlive the ssh session) at below-normal priority, bound to 127.0.0.1, and
# stopped ONLY by the PID listening on our own ports (never by process name: shared-box rule).
param([string]$cmd = 'status', [string]$which = 'all')
$repo = 'E:\SafeWatch\dev'; $logs = 'E:\SafeWatch\logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$apps = @{ admin = @{ d = 'client\adminConsole'; p = 32000 }; teacher = @{ d = 'client\teacherPortal'; p = 32002 } }
$sel = if ($which -eq 'all') { 'admin', 'teacher' } else { @($which) }
$floorGB = 3.6   # UniThrift's dev watchdog stops ITS shop below 3 GB free: we refuse to start below 3.6
function FreeGB { (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB }
function PidOn($p) { (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess }
function Up($p) { try { (Invoke-WebRequest "http://127.0.0.1:$p/login" -UseBasicParsing -TimeoutSec 5).StatusCode } catch { 'down' } }
function Spawn($line, $dir) {
  $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
  (Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = $line; CurrentDirectory = $dir; ProcessStartupInformation = $si }).ProcessId
}
foreach ($n in $sel) {
  $a = $apps[$n]; if (-not $a) { "unknown app '$n' (admin, teacher, all)"; exit 2 }
  switch ($cmd) {
    'start' {
      if (PidOn $a.p) { break }
      $f = FreeGB
      if ($f -lt $floorGB) { "${n}: NOT started, {0:N1} GB free < {1} GB floor (guest on a shared box)" -f $f, $floorGB; exit 4 }
      Spawn "cmd.exe /c node node_modules\next\dist\bin\next start -H 127.0.0.1 -p $($a.p) >> $logs\$n.log 2>&1" "$repo\$($a.d)" | Out-Null
      $t = Get-Date; while ((Up $a.p) -eq 'down' -and ((Get-Date) - $t).TotalSeconds -lt 90) { Start-Sleep 1 }
      # On-demand watchdog: one per box, exits by itself once none of our ports listen.
      $wpid = "$logs\watchdog.pid"
      if (-not ((Test-Path $wpid) -and (Get-Process -Id (Get-Content $wpid) -ErrorAction SilentlyContinue))) {
        Spawn "powershell -NoProfile -ExecutionPolicy Bypass -File $repo\deploy\dev-hosts\gk-watchdog.ps1" 'E:\SafeWatch' | Set-Content $wpid
      }
    }
    'stop' {
      $p = PidOn $a.p
      if ($p) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    }
  }
  "{0,-8} http={1} pid={2}" -f $n, (Up $a.p), (PidOn $a.p)
}
"free RAM {0:N1} GB" -f (FreeGB)
