# Forced command for the e2e runner's CONTROL key on the SafeWatch server (vf3d79q). The key's line in
# C:\ProgramData\ssh\administrators_authorized_keys is:
#   command="powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatchData\run\vf-remote.ps1",restrict ssh-ed25519 ...
# so whatever the client asks for arrives in SSH_ORIGINAL_COMMAND and only the whitelist below runs.
# Installed copy: D:\SafeWatchData\run\vf-remote.ps1 (copy it there after changing it).
$req = "$env:SSH_ORIGINAL_COMMAND".Trim()
switch -Regex ($req) {
  '^restart-api$' {
    & 'D:\SafeWatchData\run\dev-stack.ps1' restart-api api
    exit $LASTEXITCODE
  }
  # access-requests-api fakes 127.x client IPs, so it must run on the API's own machine (run-all E2E_REMOTE_RUN).
  # The full output stays in a file ON THIS PC; only a short verdict goes back. Long output through this forced-command
  # session never arrived intact and the session never closed (13 or 2 of 25 lines, 2026-11-11), while short replies
  # always did. The runner only prints PASS/FAIL summary lines anyway.
  '^suite (access-requests-api\.mjs)$' {
    $o = "D:\SafeWatchData\logs\remote-suite.out"
    $p = Start-Process node -PassThru -Wait -WindowStyle Hidden -WorkingDirectory 'D:\SafeWatch' `
      -RedirectStandardOutput $o -RedirectStandardError "$o.err" -ArgumentList "tests/e2e/$($Matches[1])"
    $lines = @(Get-Content $o) + @(Get-Content "$o.err")
    $fails = @($lines | Where-Object { $_ -match '^FAIL' } | Select-Object -First 8)
    $fails + @($lines | Where-Object { $_ -match '^(ALL PASS|\d+ FAILED)' } | Select-Object -Last 1) +
      "(full output on vf: $o)" | ForEach-Object { ($_ -replace '[^\x20-\x7E]', '?') }
    exit $p.ExitCode
  }
  # media-crop needs its fixture file ON the API's machine. Fixed source (the repo's synthetic face-1.png), fixed
  # destination under the DEV clips dir only; no arguments are accepted.
  '^media-fixture (put|clear)$' {
    $dir = 'D:\SafeWatchData\media\dev\clips\events\media-fixture'
    if ($Matches[1] -eq 'put') {
      $dst = "$dir\2026-11-10\seg_0001000_x0500_face.png"
      New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
      Copy-Item 'D:\SafeWatch\client\adminConsole\public\fixtures\face-1.png' $dst -Force
      "media-fixture: placed $dst"
    } else { Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue; "media-fixture: cleared" }
    exit 0
  }
  default {
    "refused: '$req' (allowed: restart-api, suite access-requests-api.mjs, media-fixture put|clear)"
    exit 3
  }
}
