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
  '^suite (access-requests-api\.mjs)$' {
    Set-Location 'D:\SafeWatch'
    node "tests/e2e/$($Matches[1])"
    exit $LASTEXITCODE
  }
  default {
    "refused: '$req' (allowed: restart-api, suite access-requests-api.mjs)"
    exit 3
  }
}
