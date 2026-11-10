# Attack-test the restricted keys from the UniThrift server (gk). Each attempt is time-boxed and logged to a file
# (an ssh child piped through the ssh session can stall). Read-only except `restart-api`, which starts the dev API.
$k = "$env:USERPROFILE\.ssh"; $log = 'E:\SafeWatch\logs'
function Try-Ssh($name, [string[]]$a, $sec = 40) {
  $o = "$log\keytest-$name.out"; $e = "$log\keytest-$name.err"
  $p = Start-Process ssh -PassThru -WindowStyle Hidden -RedirectStandardOutput $o -RedirectStandardError $e `
    -ArgumentList (@('-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'ConnectTimeout=15') + $a)
  if (-not $p.WaitForExit($sec * 1000)) { Stop-Process -Id $p.Id -Force; return "HUNG ${sec}s" }
  "exit $($p.ExitCode) out=[" + ((Get-Content $o) -join ' ').Trim() + "] err=[" + ((Get-Content $e) -join ' ').Trim() + "]"
}
"1 tunnel key runs a command (want: SafeWatch dev: tunnel only, NOT a hostname): " + (Try-Ssh t1 @('-i', "$k\id_sw_tunnel", 'unkno@100.73.32.85', 'hostname'))
$t = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @('-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-N',
  '-o', 'ExitOnForwardFailure=yes', '-i', "$k\id_sw_tunnel", '-L', '127.0.0.1:33063:127.0.0.1:3306', 'unkno@100.73.32.85')
Start-Sleep 8
"2 tunnel key forwards MySQL (want: True): " + (Test-NetConnection 127.0.0.1 -Port 33063 -InformationLevel Quiet -WarningAction SilentlyContinue)
"2b tunnel key forwards elsewhere, :3001 (want: refused)"
$u = Start-Process ssh -PassThru -WindowStyle Hidden -RedirectStandardError "$log\keytest-t2b.err" -ArgumentList @('-o', 'BatchMode=yes',
  '-o', 'IdentitiesOnly=yes', '-N', '-i', "$k\id_sw_tunnel", '-L', '127.0.0.1:33099:127.0.0.1:3001', 'unkno@100.73.32.85')
Start-Sleep 6
try { $c = New-Object Net.Sockets.TcpClient('127.0.0.1', 33099); $s = $c.GetStream(); $s.ReadTimeout = 3000
  $b = [Text.Encoding]::ASCII.GetBytes("GET /health HTTP/1.0`r`n`r`n"); $s.Write($b, 0, $b.Length); $buf = New-Object byte[] 64
  $n = $s.Read($buf, 0, 64); "   got $n bytes: " + [Text.Encoding]::ASCII.GetString($buf, 0, [Math]::Max(0, $n)).Split("`n")[0] } catch { "   no data: $($_.Exception.InnerException.Message)" }
foreach ($x in $t, $u) { Stop-Process -Id $x.Id -Force -ErrorAction SilentlyContinue }
"   server said: " + ((Get-Content "$log\keytest-t2b.err" -ErrorAction SilentlyContinue) -join ' ')
"3 control key runs whoami (want: refused by vf-remote.ps1): " + (Try-Ssh c1 @('-i', "$k\id_sw_ctl", 'unkno@100.73.32.85', 'whoami'))
"4 control key restart-api (want: api http=200): " + (Try-Ssh c2 @('-i', "$k\id_sw_ctl", 'unkno@100.73.32.85', 'restart-api') 120)
