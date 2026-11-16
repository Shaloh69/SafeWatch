# Production offline worker on gk (R-28, user 2026-11-11: the UniThrift server, NIGHTS only)

Every step here is PRODUCTION (P2: each needs the owner's yes). The ordered procedure is `deploy/PHYSICAL-TEST.md` §2.

| Script | Where | What |
|---|---|---|
| `vf-prod-access.ps1` | vf, owner, elevated | `swprod` account; shares `SafeWatchRec` (read, `D:\SafeWatchData\media\recordings`) + `SafeWatchClips` (change, `...\prod\clips`); ONE SMB block rule for the tailnet except the kiosk + gk (replaces the dev kiosk-only rule); `secrets\gk-prod-worker.env`. `-Undo` reverses it and restores the dev rule |
| `gk-prod-worker.ps1` | gk | `status` · `start` (refuses outside `WORKER_WINDOW`, below 4.5 GB free, or with anything missing) · `stop` · `schedule-install` / `schedule-remove` (daily S4U task at the window start: the one persistent thing on gk) |
| `gk-prod-worker-run.ps1` | gk (detached) | MySQL tunnel 127.0.0.1:33066 (gk's existing forward-only key), production shares, worker from `E:\SafeWatch\prod` with OpenVINO, 4 threads, `WORKER_ID=gk-gklhcri`; tears down on exit |
| `gk-prod-watchdog.ps1` | gk | stops the worker past 2.5 GB or below 3.2 GB free (UniThrift's own watchdog acts at 3 GB); the job is re-queued on the next start |
| `gk-prod-common.ps1` | gk | `FreeGB`, `Inside` (the window rule), dot-sourced by the scripts above |
| `gk-resume-test.ps1` | gk (dev checkout) | tests the resume loop with `gk-prod-worker-run.ps1 -Test` (own root, fake worker; nothing of production) |

Setup on gk already done for the R-28 measurement: `E:\SafeWatch\py312` (NuGet Python), `E:\SafeWatch\venv`,
`E:\SafeWatch\models\ppe_openvino_model`, `E:\SafeWatch\insightface\models\buffalo_l`. Code: `node tools/dev-hosts.mjs
release gk --yes-production` (committed HEAD only; never the dev checkout, which every test run re-syncs).

Status 2026-11-11 (S3 session 7): `vf-prod-access.ps1` run (owner), env copied, `release gk` at 624f262,
`schedule-install` done (task `SafeWatchProdWorker` Ready, next run 19:00). Seen from gk as swprod: `SafeWatchRec` mounts
read-only (write refused), `SafeWatchClips` mounts and accepts write + delete; vf:445 reachable from gk and the kiosk.
**First scheduled run 2026-11-11 19:00: seen working** (task result 0; tunnel + both shares under S4U with explicit
`net use` credentials; engines 4.2 s, RSS ~1 GB; production DB; heartbeat `gk-gklhcri`). Logs: `E:\SafeWatch\logs\prod-worker*.log`
(`prod-worker.log` = the run script; the worker's own lines are in `prod-worker.err.log`: Python logging writes to stderr).

## Gotchas found on the first run
- **Ghost firewall rules on vf.** The old dev rules (2 made by `New-NetFirewallRule`, 1 by netsh) were in the firewall's
  ACTIVE store but not its persistent store, so `netsh delete` and the COM `Rules.Remove` both fail with 0x2 ("file not
  found") while netsh still lists them, and they kept blocking gk (block beats allow). MpsSvc can't be restarted by
  admins (its SDDL has no stop right); a reboot would drop them. Fix used (owner's yes): per ghost ID,
  `New-NetFirewallRule -Name '{id}' -Enabled False -PolicyStore PersistentStore` (it says "already exists" but writes the
  stored copy), then `Remove-NetFirewallRule -Name '{id}' -PolicyStore PersistentStore` removes it from both stores.
  List ghosts: `Get-NetFirewallRule -PolicyStore ActiveStore` vs `-PolicyStore PersistentStore`.
- **USERDOMAIN over OpenSSH on gk is `WORKGROUP`**: `WORKGROUP\transfer` maps to no SID. Use
  `[Security.Principal.WindowsIdentity]::GetCurrent().Name` (DESKTOP-GKLHCRI\transfer).
- **Bash heredocs on the laptop collapse `\\` to `\`** in scripts written for remote PowerShell (a UNC became
  `\100.73.32.85\...` → `net use` error 67). Write such scripts with the Write tool.

## Resume after a RAM stop (2026-11-13)
Both first nights the watchdog stopped the worker on gk's low free RAM (UniThrift/EcoCharge load; 01:00 and 23:50) and
nothing restarted it until 19:00. Now the watchdog leaves `logs\prod-worker.ramstop`; the run script waits inside the
window until free RAM has stayed >= 4.5 GB for 5 min, then starts the worker again (`resumed after RAM stop (n/6)`), at
most 6 times a night; it ends when the window closes. A crash or the worker's own window exit is logged with its real
exit code and not retried. Tunables (env, for tests): `SW_STOP_FREE_GB`, `SW_RESUME_FREE_GB`, `SW_RESUME_SUSTAIN_S`,
`SW_RESUME_POLL_S`, `SW_MAX_RESUMES`. Tested on gk (`gk-resume-test.ps1`): stop -> resume x2 -> give up; window closes
while waiting; own exit not resumed.

## EcoCharge turned off on gk (owner, 2026-11-17)
To give the night worker more RAM the owner had EcoCharge stopped and disabled on gk: its 16 scheduled tasks, the
`EcoChargeAI` service, its process tree and the `ecocharge-mysql` container (`gk-ecocharge-off.ps1`, exact names only).
Kept on purpose: `EcoChargeDockerGuard` and Docker, because the guard repairs the Docker engine that UniThrift's and
EngiRent's databases also use. Undo on gk: `powershell -File E:\SafeWatch\ops\gk-ecocharge-on.ps1` (restores every task
state, the service start type and the container from `E:\SafeWatch\logs\ecocharge-off-20261117.json`).
