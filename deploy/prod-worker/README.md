# Production offline worker on gk (R-28, user 2026-11-11: the UniThrift server, NIGHTS only)

Every step here is PRODUCTION (P2: each needs the owner's yes). The ordered procedure is `deploy/PHYSICAL-TEST.md` §2.

| Script | Where | What |
|---|---|---|
| `vf-prod-access.ps1` | vf, owner, elevated | `swprod` account; shares `SafeWatchRec` (read, `D:\SafeWatchData\media\recordings`) + `SafeWatchClips` (change, `...\prod\clips`); ONE SMB block rule for the tailnet except the kiosk + gk (replaces the dev kiosk-only rule); `secrets\gk-prod-worker.env`. `-Undo` reverses it and restores the dev rule |
| `gk-prod-worker.ps1` | gk | `status` · `start` (refuses outside `WORKER_WINDOW`, below 4.5 GB free, or with anything missing) · `stop` · `schedule-install` / `schedule-remove` (daily S4U task at the window start: the one persistent thing on gk) |
| `gk-prod-worker-run.ps1` | gk (detached) | MySQL tunnel 127.0.0.1:33066 (gk's existing forward-only key), production shares, worker from `E:\SafeWatch\prod` with OpenVINO, 4 threads, `WORKER_ID=gk-gklhcri`; tears down on exit |
| `gk-prod-watchdog.ps1` | gk | stops the worker past 2.5 GB or below 3.2 GB free (UniThrift's own watchdog acts at 3 GB); the job is re-queued on the next start |

Setup on gk already done for the R-28 measurement: `E:\SafeWatch\py312` (NuGet Python), `E:\SafeWatch\venv`,
`E:\SafeWatch\models\ppe_openvino_model`, `E:\SafeWatch\insightface\models\buffalo_l`. Code: `node tools/dev-hosts.mjs
release gk --yes-production` (committed HEAD only; never the dev checkout, which every test run re-syncs).

Status 2026-11-11: written and parse-checked; NOT run (each step waits for its yes). Logs: `E:\SafeWatch\logs\prod-worker*.log`.
