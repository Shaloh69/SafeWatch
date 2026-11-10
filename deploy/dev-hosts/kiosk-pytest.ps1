# AIserver pytest ON the kiosk PC (called by `node tools/dev-hosts.mjs pytest [args]`). Below-normal priority (the
# live UniThrift kiosk keeps the CPU); pytest inherits it. Pure-logic tests: no DB, no shares needed.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$pyArgs)
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$env:OV_THREADS = '2'
Set-Location 'C:\SafeWatch\dev\server\AIserver'
& 'C:\SafeWatch\venv\Scripts\python.exe' -m pytest -q @pyArgs
exit $LASTEXITCODE
