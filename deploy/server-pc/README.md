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
| Process manager | `D:\SafeWatchData\run\dev-stack.ps1 start\|stop\|status\|restart-api` | NSSM services `SafeWatch*` (`prod-services.ps1`) |
| Media | `D:\SafeWatchData\media\dev\clips` | `D:\SafeWatchData\media\prod\clips`, recordings in `...\media\recordings` (7 days) |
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

## Runbook (production)
```
# laptop: git bundle create safewatch.bundle --all ; scp safewatch.bundle unkno@100.73.32.85:D:/SafeWatchData/
git clone D:\SafeWatchData\safewatch.bundle D:\SafeWatchProd      # first time; later: git -C D:\SafeWatchProd pull --ff-only origin main
copy D:\SafeWatchData\api-package-lock.json D:\SafeWatchProd\server\APIserver\package-lock.json   # until it is committed
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-env.ps1
npm ci in server\APIserver, client\adminConsole, client\teacherPortal; npx next build in both clients
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-db-init.ps1 -AdminEmail <email>
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-services.ps1 -Action install ; then -Action start
powershell -File D:\SafeWatchProd\deploy\server-pc\prod-url.ps1
```
Update: pull, `npm ci` where lockfiles changed, rebuild the clients, `prod-services.ps1 -Action stop`
then `start`.

## Undo
- Services + firewall rule: `prod-services.ps1 -Action remove`
- Code: delete `D:\SafeWatchProd`. Tools: `D:\SafeWatchData\bin`, `D:\SafeWatchData\mediamtx`.
- Production DB contents: drop the 14 tables in `safewatch` (the DB and `sw_prod` stay).
- Admin password file: `D:\SafeWatchData\secrets\prod-admin.txt`.
