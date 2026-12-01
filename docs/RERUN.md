# SafeWatch: how to bring everything back from GitHub

Written 2026-12-01, when the development laptop was cleared. The code and docs are on GitHub; **production keeps running
on the SafeWatch server PC** and nothing in this guide is needed to keep it running. Use it to get a working copy again,
to change and redeploy the system, or to rebuild a machine.

Repository: `https://github.com/Shaloh69/SafeWatch` (public: never commit a real student, a secret or a live link).

## 1. What lives where

| Machine | Role | Notes |
|---|---|---|
| **SafeWatch server PC** `desktop-vf3d79q`, Tailscale `100.73.32.85` | Production: MySQL 8.4, API, Admin Console, Teacher Portal, front proxy, MediaMTX recorder, two Cloudflare Quick Tunnels, worker #1 (all Windows services, auto-start) | Production checkout `D:\SafeWatchProd`; data `D:\SafeWatchData` (recordings, clips, logs, **secrets**); dev stack `D:\SafeWatch` + DB `safewatch_dev` |
| **UniThrift / EcoCharge server PC** `desktop-gklhcri`, `100.122.239.125` | Production worker #2 (shared job queue), dev dashboards, e2e tests + Playwright | Checkouts `E:\SafeWatch\prod` and `E:\SafeWatch\dev`; worker secrets `E:\SafeWatch\secrets\prod-worker.env` |
| **Camera relay PC** `desktop-0eu8dnd` (Lenovo, Windows 10, cmd only), `100.125.177.109` | Relays the EMEET (camera 1) and DJI Osmo Pocket 3 (camera 2) to the server's MediaMTX | `C:\SafeWatchRelay` (relay.ps1, camera-N.env, logs); logon tasks `SafeWatchRelay-camera-1/2` |
| **UniThrift kiosk** `desktop-plnv8vd`, `100.127.67.64` | Dev worker + pytest (guest machine, nothing persistent) | |
| Kaggle (private) | PPE model training: dataset `shemjoshuadumpor/safewatch-ppe-v1`, notebook `safewatch-ppe-train-v1` | `best.pt` of run 1 is in the notebook output; production runs its OpenVINO export from `D:\SafeWatchWorker\models` on the server PC |

Secrets are **never** in git. They live on the machines above: `D:\SafeWatchData\secrets\` on the server PC (`mysql.env`,
`prod-admin.txt`, `prod-test-teacher.txt`, `swprod.txt`, `swworker.txt`, ...), each app's `.env` next to it on the
server PC, and `E:\SafeWatch\secrets\` on gk. To read one (on your own terminal, never paste into a chat or a commit):
`ssh unkno@100.73.32.85 "type D:\SafeWatchData\secrets\prod-admin.txt"`.

## 2. A new laptop (editing, git, ssh only: no servers run on the laptop, R-30)

1. Install **Git**, **Node.js 22+**, **Python 3.12** (only for small scripts), **Tailscale**, and an **OpenSSH** client.
2. Join the tailnet (`tailscale up`, same account as the server PC) and check `tailscale status` lists the machines above.
3. Put your ssh key on the machines: append your public key to `C:\ProgramData\ssh\administrators_authorized_keys` on the
   server PC (user `unkno`) and on gk (user `transfer`); on the relay PC to `C:\Users\lenovo\.ssh\authorized_keys`, or to
   `C:\ProgramData\ssh\administrators_authorized_keys` if `lenovo` is an administrator (Windows OpenSSH reads that one then).
4. Clone: `git clone https://github.com/Shaloh69/SafeWatch.git` and `cd SafeWatch`.
5. Read, in order: `CLAUDE.md`, `docs/PROGRESS.md` (status line + newest rows), `docs/track/TRACK-RULES.md`,
   `deploy/server-pc/README.md`, `deploy/dev-hosts/README.md`.
6. Dashboards type-check locally: `cd client/adminConsole && npm ci && npx tsc --noEmit` (same for `client/teacherPortal`).

## 3. Develop and test (on the dev hosts)

Everything is driven from the laptop by `node tools/dev-hosts.mjs`:
- `sync vf,gk` ships the working tree; `api start|stop|restart` runs the dev API on the server PC (port 3001, DB `safewatch_dev`);
- `dash start|stop all` runs the dev dashboards on gk (they run `next start`: rebuild after a sync);
- `test [--only a,b] [--no-ui]` runs the e2e suites ON gk and **reseeds the fixtures before every suite**
  (a single suite through `deploy/dev-hosts/gk-run-suite.ps1 <suite>.mjs` does not reseed);
- `pytest` (kiosk) or, on gk: `cd server\AIserver; E:\SafeWatch\venv\Scripts\python.exe -m pytest -q` (92 tests);
- APIserver unit tests: `cd server/APIserver && node --test test/*.test.js`.
Stop what you started when you are done.

## 4. Release to production (each step needs the owner's explicit yes)

1. Commit (production only runs committed code); stash any work in progress.
2. `node tools/dev-hosts.mjs release vf --yes-production` (and `release gk --yes-production` for worker changes).
3. Database changes: on the server PC `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-migrate.ps1` (dry run),
   then `-Only <id> -Apply`.
4. Restart only what changed: API `Restart-Service SafeWatchAPI`; dashboards
   `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-update.ps1 -DashboardsOnly` (keeps the tunnel links);
   worker on the server PC `Restart-Service SafeWatchWorker`; worker on gk
   `powershell -File E:\SafeWatch\prod\deploy\prod-worker\gk-prod-worker.ps1 stop` then `start`.
5. Never restart `SafeWatchTunnel` / `SafeWatchTunnelAdmin` unless you want new links. Current links:
   `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-url.ps1` on the server PC. Admin over Tailscale: `http://100.73.32.85:4080`.

## 5. Rebuilding a machine from scratch

- **Server PC**: `deploy/server-pc/README.md` (MySQL, `prod-db-init.ps1`, `prod-env.ps1`, `prod-migrate.ps1`, `prod-services.ps1 -Action install -AutoStart`, `vf-worker.ps1 setup/env/install`). Restore the database and `D:\SafeWatchData` from a backup if you have one; otherwise it starts empty.
- **gk worker**: `deploy/prod-worker/README.md` (`gk-prod-worker.ps1 schedule-install`; never the python.org installer on gk).
- **Camera relay PC**: `camera-relay-pc/README.md` (ffmpeg, `install.ps1`, one `camera-N.env` per camera). If it ever
  drops off Tailscale: `tailscale logout & tailscale up --unattended --hostname=desktop-0eu8dnd & tailscale ip -4` in cmd.
- **PPE model**: retrain with `scripts/kaggle/train_ppe.ipynb` (dataset built by `scripts/kaggle/build_dataset.py`), or download `best.pt` from the Kaggle notebook output and export it to OpenVINO (R-29).
- **Defence report PDF**: `python scripts/report/defense_report.py` needs the Kaggle run-1 output folder and `prod_stats.json` (read-only production counts); paths are at the top of the script.

## 6. Working with Claude Code

Open the cloned folder in Claude Code and paste the newest `docs/track/CONTINUE-*.md` prompt. Commit ids cited in older
docs were rewritten once (2026-12-01): `docs/progress-log/commit-map-2026-12-01.md` maps old to new.
