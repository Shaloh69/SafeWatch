# Server PC deployment (desktop-vf3d79q)

R-25: everything runs on the server PC. Reach it over Tailscale (`ssh unkno@100.73.32.85`; the
remote shell is Windows PowerShell 5.1, so copy multi-line scripts as `.ps1` and run them with
`powershell -NoProfile -ExecutionPolicy Bypass -File`). Code arrives as a git bundle (no push: the
repo is public). Secrets live only in `D:\SafeWatchData\secrets\` (Admins + SYSTEM).

| | Dev (fixture data) | Production |
|---|---|---|
| Checkout | `D:\SafeWatch` | `D:\SafeWatchProd` |
| DB / user | `safewatch_dev` / `sw_dev` | `safewatch` / `sw_prod` (sw_dev cannot read it) |
| API / admin / teacher | :3001 / :3100 / :3102, all Tailscale-only | :4001 / :4100 / :4102, localhost only |
| How people reach it | `http://100.73.32.85:3100` etc. | Admin: `http://100.73.32.85:4080` (Tailscale). Teachers: the Quick Tunnel URL |
| Process manager | `D:\SafeWatchData\run\dev-stack.ps1 start\|stop [api,admin,teacher]`, `status`, `restart-api` (source: `deploy/server-pc/dev-stack.ps1`). Matches ONLY processes started by absolute path under `D:\SafeWatch\` and never stops a service's child (2026-11-12: the old `*src\index.js*` match killed production's NSSM API) | NSSM services `SafeWatch*` (`prod-services.ps1`), **Manual, stopped** |
| When it runs | Only the parts the current task needs (e.g. `start api,teacher`), stopped when done | **Not during development** (user, 2026-11-09). Starting it is a P2 action: ask first |
| Media | `D:\SafeWatchData\media\dev\clips` | `D:\SafeWatchData\media\prod\clips`, recordings in `...\media\recordings` (7 days) |
| Recorder (MediaMTX) | **none** (dev `.env` has no `MEDIAMTX_API_URL` since 2026-11-12: `localhost:9997` here IS production's; S-13). Camera health says "Recorder unreachable" | `127.0.0.1:9997`; `MEDIAMTX_RECORD_ROOT=D:\SafeWatchData\media\recordings` is in `prod-env.ps1` but NOT yet in the live production `.env` (appending it + an API restart = a yes) |
| Logs | `D:\SafeWatchData\logs\dev` | `D:\SafeWatchData\logs\prod` (10 MB rotation) |

Media is on D: (Seagate HDD, 328 GB free on 2026-11-09): the least-used disk with the most space; C:
is the NVMe system disk.

## Production layout
- `proxy.js`: one origin per audience. Public `127.0.0.1:8080` (the tunnel's target): `/api` +
  `/socket.io` → API, the rest → Teacher Portal, admin login refused. Tailnet `:4080`: `/api` +
  `/socket.io` → API, the rest → Admin Console, `CF-Connecting-IP` overwritten with the real peer.
- Dashboards are built with `NEXT_PUBLIC_API_URL` empty (same origin), so the changing Quick Tunnel
  URL needs no rebuild.
- `mediamtx.yml`: RTSP ingest + control API only (R-14 no live feed: HLS/WebRTC/RTMP/SRT off).
  Publish from Tailscale only; read/API from localhost only (S-2).
- Quick Tunnel: the public URL **changes whenever `SafeWatchTunnel` restarts** (and on reboot).
  `prod-url.ps1` prints the current one. A named tunnel on an owned domain removes that.
- Seed scripts refuse to run against production (`SAFEWATCH_ENV=production` / `sw_prod`).
- **Firewall reality (checked 2026-11-09):** Tailscale installs `Tailscale-In`, which admits every
  tailnet peer to every listening port. The "Tailscale only" rules here only keep the LAN out (the
  Ethernet adapter is on the Public profile, default block). So anything that must not be reached
  even from the tailnet binds to 127.0.0.1: the prod API (`HOST=127.0.0.1`), both prod dashboards,
  the public proxy listener, the MediaMTX API. Only :4080 (Admin Console) and :8554 (Pi publish)
  listen on all interfaces. The dev stack (:3001/:3100/:3102) is tailnet-reachable on purpose.

## Runbook (production)
```
# laptop: git bundle create safewatch.bundle --all ; scp safewatch.bundle unkno@100.73.32.85:D:/SafeWatchData/
git clone D:\SafeWatchData\safewatch.bundle D:\SafeWatchProd      # first time; later: git -C D:\SafeWatchProd pull --ff-only origin main
copy D:\SafeWatchData\api-package-lock.json D:\SafeWatchProd\server\APIserver\package-lock.json   # until it is committed
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-env.ps1
npm ci in server\APIserver, client\adminConsole, client\teacherPortal; npx next build in both clients
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-db-init.ps1 -AdminEmail <email>
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-services.ps1 -Action install   # Manual start type
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-services.ps1 -Action start     # only with a yes
# going live (boot start): -Action install -AutoStart
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-url.ps1
```
Update: pull, `npm ci` where lockfiles changed, rebuild the clients, `prod-services.ps1 -Action stop`
then `start`.

## Offline worker on ANOTHER machine (R-28, user 2026-11-10)
The server PC also hosts EngiRent and had 0.67 GB RAM free; the worker needs ~1.1 GB (OpenVINO default, R-29), so it
runs on a separate machine. **Which one (user, 2026-11-11): gk, the UniThrift server (Ryzen 5 5600GT), at NIGHT only**
(results may arrive late, R-14), as a guest: below-normal, `OV_THREADS=4` (a third of its 12 threads), yields RAM to
UniThrift. Measured there 2026-11-11 02:2x (`deploy/dev-hosts/gk-engine-smoke.ps1`, real engines, synthetic 1080p frame):
1.47 / **0.87** / 0.67 s/frame at 2 / 4 / 6 threads, RSS 0.88 GB (the kiosk i3: 8.95 s at 2). ≈ 45 min–1 h per class with
10 min of walk-by motion at 5 fps → ~10–14 class-cameras per 11-hour night. Its Python is the relocatable NuGet build in
`E:\SafeWatch\py312` (`kiosk-setup.ps1 nuget -Root E:\SafeWatch`, never the python.org installer there: see
`deploy/dev-hosts/README.md`). Nothing below is set up for production yet. **Every server-side step is a production change
and needs its own yes (P2); so does a production worker on gk (a night-window start/stop, the shares, the tunnel).**

What the worker needs from the server PC, and the recommended way to give it:

| Need | Recommended | Server change? |
|---|---|---|
| MySQL (`safewatch`) | SSH local forward from the worker machine, kept up by a service on that machine: `ssh -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85`, then `DB_HOST=127.0.0.1 DB_PORT=33063`. MySQL stays bound to localhost on the server | none (SSH over Tailscale already works) |
| Recordings (read) | SMB share of `D:\SafeWatchData\media\recordings` (read-only), Windows Firewall rule for SMB scoped to the worker's Tailscale IP only; `RECORDINGS_DIR=\\100.73.32.85\SafeWatchRec` | **yes**: share + firewall rule |
| Clips + crops (write) | SMB share of `D:\SafeWatchData\media\prod\clips` (read-write, worker account only); `CLIPS_DIR=\\100.73.32.85\SafeWatchClips`. The API serves clips and crops from this folder, so the worker MUST write into it (relative paths in the DB) | **yes**: share |
| Liveness | `worker_status` heartbeat in MySQL (migration s39): Camera health shows "AI worker not responding" after 120 s of silence; Settings → Detection shows the values it runs with | migration s39 on production (**yes**) |

Worker machine env: the DB_* above, `RECORDINGS_DIR`, `CLIPS_DIR`, `APP_TZ=Asia/Manila` (and `SEGMENT_TZ` = the server's
zone if it differs), `PPE_BACKEND=openvino` (default), `WORKER_ID=<short name>` (otherwise the host name, which need not
be ASCII). Run `python -m app.worker` as a service on that machine; one worker only (the API warns when two report in).

Known risks, check before going live:
- **Clock skew: handled (2026-11-11).** The newest segment counts as finished only when its mtime is 30 s old AND its size
  has not changed for 30 s on the worker's own monotonic clock (`segments.SizeHold`), so a worker clock running ahead can
  no longer queue a file still being written. Seen live over the dev SMB share (`kiosk-smb-probe.ps1` +
  `vf-grow-segment.ps1`, mtime pushed 120 s back): the mtime-only rule said FINISHED on every scan while the file grew,
  the size rule held it and finished it 30.2 s after the last write was seen. Cost: the last segment of a class waits
  about one scan longer. Real vf↔kiosk skew measured < 1 s. Keep Windows Time on anyway (event times use the DB clock).
- **Bandwidth.** The motion pre-pass reads every recorded byte (~3–4 GB per 2-hour class per camera at 1080p). Fine on a
  LAN; slow over a remote Tailscale link.
- **Share down = job fails.** A segment the worker cannot open fails and is retried (`WORKER_MAX_ATTEMPTS`, 3), then gives
  up; Camera health lists gave-up segments in red.

Undo: remove the two shares and the firewall rule (`Remove-SmbShare SafeWatchRec, SafeWatchClips`), stop the worker
service on the other machine. The `worker_status` table can stay (`DROP TABLE worker_status` to remove it).

## Undo
- Services + firewall rule: `prod-services.ps1 -Action remove`
- Code: delete `D:\SafeWatchProd`. Tools: `D:\SafeWatchData\bin`, `D:\SafeWatchData\mediamtx`.
- Production DB contents: drop the 14 tables in `safewatch` (the DB and `sw_prod` stay).
- Admin password file: `D:\SafeWatchData\secrets\prod-admin.txt`.
