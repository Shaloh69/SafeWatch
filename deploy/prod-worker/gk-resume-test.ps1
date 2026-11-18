# Dev test of the RESUME loop in gk-prod-worker-run.ps1 -Test (2026-11-13). Own root E:\SafeWatch\test-resume, fake
# worker, no tunnel/shares/env file: nothing of production is touched. Run on gk from the dev checkout:
#   node tools/dev-hosts.mjs on gk -- '& .\deploy\prod-worker\gk-resume-test.ps1'
$root = 'E:\SafeWatch\test-resume'; $log = "$root\logs\prod-worker.log"
$run = "$PSScriptRoot\gk-prod-worker-run.ps1"
Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
function Run-Case($name, $vars) {
  "=== $name ==="
  foreach ($k in $vars.Keys) { Set-Item "env:$k" $vars[$k] }
  & powershell -NoProfile -ExecutionPolicy Bypass -File $run -Test -TestRoot $root
  Get-Content $log | ForEach-Object { '  ' + $_ }
  Remove-Item $log -ErrorAction SilentlyContinue
}
$fast = @{ SW_RESUME_SUSTAIN_S = '4'; SW_RESUME_POLL_S = '2' }
# A) the watchdog stops at once (free RAM is always < 999 GB); RAM "comes back" at once (>= 0.1 GB): 2 resumes, then give up
Run-Case 'A: stop -> resume x2 -> give up' ($fast + @{ WORKER_WINDOW = '00:00-23:59'; SW_STOP_FREE_GB = '999'; SW_RESUME_FREE_GB = '0.1'; SW_MAX_RESUMES = '2' })
# B) RAM never comes back (>= 999 GB) and the window closes ~2 min from now (Manila time): the wait ends with the window
$now = [DateTime]::UtcNow.AddHours(8); $end = $now.AddMinutes(2)
$win = '{0:HH:mm}-{1:HH:mm}' -f $now.AddMinutes(-60), $end
Run-Case "B: RAM never back, window $win closes" ($fast + @{ WORKER_WINDOW = $win; SW_STOP_FREE_GB = '999'; SW_RESUME_FREE_GB = '999'; SW_MAX_RESUMES = '6' })
# C) the worker exits BY ITSELF (window close / crash): no marker -> logged with its code, never resumed
Run-Case 'C: own CLEAN exit (0) is not restarted' ($fast + @{ WORKER_WINDOW = '00:00-23:59'; SW_STOP_FREE_GB = '0'; SW_RESUME_FREE_GB = '0.1'; SW_MAX_RESUMES = '6'; SW_TEST_WORKER_S = '5'; SW_TEST_WORKER_EXIT = '0' })
# D) 2026-11-18: a CRASH (exit 1, e.g. the recordings share dropped; 4 = hung scan) inside the window is restarted, capped
Run-Case 'D: crash -> restart x2 -> give up' ($fast + @{ WORKER_WINDOW = '00:00-23:59'; SW_STOP_FREE_GB = '0'; SW_RESUME_FREE_GB = '0.1'; SW_MAX_RESUMES = '6'; SW_TEST_WORKER_S = '3'; SW_TEST_WORKER_EXIT = '1'; SW_MAX_CRASH_RESTARTS = '2'; SW_CRASH_PAUSE_S = '2' })
# E) 2026-11-18 backoff: the pause doubles to a cap (expect 2 s, 4 s, 5 s, then give up after 3 in a row)
Run-Case 'E: crash backoff 2 -> 4 -> 5 s, give up after 3 in a row' ($fast + @{ WORKER_WINDOW = '00:00-23:59'; SW_STOP_FREE_GB = '0'; SW_RESUME_FREE_GB = '0.1'; SW_MAX_RESUMES = '6'; SW_TEST_WORKER_S = '3'; SW_TEST_WORKER_EXIT = '1'; SW_MAX_CRASH_RESTARTS = '3'; SW_CRASH_PAUSE_S = '2'; SW_CRASH_PAUSE_MAX_S = '5' })
# F) a run that lasted >= SW_HEALTHY_RUN_S resets the count: cap 2 but never given up (always "1/2"), ends with the window
$now = [DateTime]::UtcNow.AddHours(8)
$win = '{0:HH:mm}-{1:HH:mm}' -f $now.AddMinutes(-60), $now.AddMinutes(1)
Run-Case "F: healthy runs reset the count, window $win closes" ($fast + @{ WORKER_WINDOW = $win; SW_STOP_FREE_GB = '0'; SW_RESUME_FREE_GB = '0.1'; SW_MAX_RESUMES = '6'; SW_TEST_WORKER_S = '4'; SW_TEST_WORKER_EXIT = '1'; SW_MAX_CRASH_RESTARTS = '2'; SW_CRASH_PAUSE_S = '2'; SW_HEALTHY_RUN_S = '3' })
"leftover fake workers: " + @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*Start-Sleep*exit*' }).Count
Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
