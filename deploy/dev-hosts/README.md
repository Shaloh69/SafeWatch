# SafeWatch dev hosts: nothing runs on the laptop (R-30, user 2026-11-10)

> "I want you to spread the dev servers to [UniThrift's] kiosk PC and its server PC. I don't want any dev servers on my
> laptop, only the three PCs." Placement R-30 = split by load (AskUserQuestion); R-31 = yes to the worker's SMB share.

The laptop keeps **editing, git and ssh**. `start.bat` and `run-all.mjs --own-api` / the laptop Docker DB (33062) refuse to
run. Everything else is driven from the laptop with **`node tools/dev-hosts.mjs`**.

| PC | Role for SafeWatch | Measured 2026-11-10 | Also runs (never touch) |
|---|---|---|---|
| **vf** SafeWatch server `desktop-vf3d79q` 100.73.32.85 (`unkno`, PowerShell) | dev MySQL `safewatch_dev`, **dev API :3001** (`D:\SafeWatchData\run\dev-stack.ps1`), dev media `D:\SafeWatchData\media\dev\{clips,recordings}`, SMB shares for the worker | Ryzen 7 5700X 16T, 16 GB, **1.3 GB free** | SafeWatch production (Stopped, Manual: a yes to start) |
| **gk** UniThrift server `desktop-gklhcri` 100.122.239.125 (`transfer`, PowerShell) | **dev admin 127.0.0.1:32000, dev teacher 127.0.0.1:32002** (`next start`, on demand), **e2e runner + Playwright Chromium**; all under `E:\SafeWatch` | Ryzen 5 5600GT 12T, 24 GB, 4.1 GB free; **C: 5 GB free** (use E:) | live EcoCharge, live UniThrift, UniThrift dev (its watchdog stops ITS shop below 3 GB free) |
| **kiosk** UniThrift kiosk `desktop-plnv8vd` 100.127.67.64 (`unithrift-kiosk`, **cmd.exe** login shell) | **offline worker** + **AIserver pytest**; private Python 3.12 + venv under `C:\SafeWatch` | i3-4150 4T, 12 GB, 7.5 GB free | **the LIVE UniThrift kiosk** (UniThriftKioskDisplay/Bridge/CameraServer) |

Links: gk↔kiosk 3 ms (same LAN), vf↔gk / vf↔kiosk 5–11 ms direct over Tailscale.

## Guest rules (two of the three PCs belong to other projects)
- **Nothing persistent on gk or kiosk.** No scheduled tasks, no services: everything starts on demand as a detached
  (WMI-created) process and is gone after `stop` or a reboot.
- **Stop only by PID on our own ports / our own PID files.** Never search processes by name or command line on gk (the
  UniThrift shared-server rule: a broad match once took EngiRent down).
- **Below-normal priority** everywhere; the worker uses 2 of the kiosk's 4 threads (`OV_THREADS=2`).
- **We yield first on RAM:** gk dashboards and builds refuse below 3.6 GB free and an on-demand watchdog stops them below
  3.2 GB (UniThrift's own acts at 3 GB). The kiosk worker refuses below 4 GB free and its watchdog stops it past 2.5 GB
  or below 3 GB free.
- **Nothing exposed:** gk's dashboards bind 127.0.0.1; the worker reaches MySQL through an SSH forward. vf's dev API was
  already tailnet-reachable (rule "SafeWatch dev (Tailscale only)").

## Day to day (from the laptop)
```
node tools/dev-hosts.mjs sync [vf,gk,kiosk]       # working tree -> git bundle -> scp -> checkout; sha checked
node tools/dev-hosts.mjs status                   # free RAM + our pieces on all three
node tools/dev-hosts.mjs api start|stop|restart   # dev API on vf
node tools/dev-hosts.mjs dash start|stop admin|teacher|all   # dev dashboards on gk (one at a time when you can)
node tools/dev-hosts.mjs test [--only a,b] [--no-ui]         # sync vf+gk, run run-all ON gk, copy screenshots back
node tools/dev-hosts.mjs pytest [args]            # AIserver pytest ON the kiosk PC
node tools/dev-hosts.mjs worker start|stop|status # offline worker ON the kiosk PC
node tools/dev-hosts.mjs on <vf|gk|kiosk> -- <PowerShell>    # anything else, in that host's checkout
```
Screenshots come back to `design/screenshots/e2e/` (gitignored) and still have to be READ (TRACK-RULES §3).
Always stop what you started: `dash stop all`, `worker stop`, `api stop`.

**Long steps run detached:** run in the ssh session's own pipe, `npm ci` on gk stalled for 18 minutes (nothing moved);
the same step detached (`gk-setup.ps1 bg deps`) finished in 1 minute. Use `bg` for any step over a minute.

## One-time setup

### gk (UniThrift server)
`node tools/dev-hosts.mjs sync gk`, then in order (each is `on gk -- '& .\deploy\dev-hosts\gk-setup.ps1 bg <step>'`, log
`E:\SafeWatch\logs\setup-<step>.log`): `deps`, `build` (dashboards' `.env.local` → `NEXT_PUBLIC_API_URL=http://100.73.32.85:3001`,
heap capped at 1.5 GB), `browsers`. Rebuild after a dashboard change (`bg build`). Keys made there:
`~transfer\.ssh\id_sw_tunnel` (MySQL forward only) and `id_sw_ctl` (vf-remote.ps1 whitelist only); vf's host key is in
`~transfer\.ssh\known_hosts` (copied from the laptop's trusted entry).

### kiosk (UniThrift kiosk)
`sync kiosk`, then `kiosk-setup.ps1 python` (Python 3.12.10, Authenticode-checked, `C:\SafeWatch\py312`, no PATH/launcher/
association changes) and `kiosk-setup.ps1 venv` (detached; `requirements-cpu.txt` + pytest).
- **No Visual C++ runtime on this PC** (nothing in System32): OpenVINO and onnxruntime failed with "DLL load failed".
  Fixed app-locally, not system-wide: a matched, Microsoft-signed 14.50 set (`msvcp140{,_1,_2}`, `vcruntime140{,_1}`,
  `concrt140`) copied from the laptop's System32 with `push` into `C:\SafeWatch\vcrt`, then `kiosk-setup.ps1 vcrt` checks
  the signatures and puts them in `C:\SafeWatch\py312` (the app folder Windows searches). `deploy/dev-hosts/dll_deps.py`
  lists any import a .pyd can't resolve.
- **Copies over its Wi-Fi drop** (plain `scp -r` failed 3/3 on the 166 MB face model): use
  `node tools/dev-hosts.mjs push kiosk <local> <remoteDir>` (16 MB pieces, each verified after upload, sha256 of the whole).
- Models: `C:\SafeWatch\models\{ppe.pt,ppe_openvino_model}`; buffalo_l → `C:\Users\my computer\.insightface\models\buffalo_l`.
- Key `C:\SafeWatch\keys\id_sw_tunnel` (MySQL forward only); vf's host key in `C:\SafeWatch\keys\known_hosts`.

**Measured 2026-11-10 on the kiosk** (`deploy/dev-hosts/engine_smoke.py`, real engines, synthetic 1920×1080 frame):
OpenVINO backend, load 17–19 s, **RSS 0.86 GB**, **8.95 s/frame** with `OV_THREADS=2` at below-normal, 11.2 s with 4
threads (CPU already ~70% from the live kiosk). Fine for dev runs on short fixture clips; too slow for real classes:
which PC runs the PRODUCTION worker is still R-28.

## Verified 2026-11-10 (what was actually run)
- `sync` to all three: each checkout reports the laptop's snapshot sha (`status`: all at the same commit).
- vf: dev API started with `dev-stack.ps1 start api`, `/health` 200 from gk in 200 ms; `safewatch_dev` has every
  migration through s39 (`deploy/dev-hosts/db-check.js`).
- gk: `deps`, `build` (both dashboards), `browsers`; `node deploy/dev-hosts/gk-smoke.mjs`: both login pages HTTP 200,
  no console/page errors, splash gone, form visible; screenshots read. Dashboards stopped after; watchdog exited itself.
- kiosk: `node tools/dev-hosts.mjs pytest` → **44 passed** (same as the laptop); engine smoke above.
- laptop: `start.bat` and `run-all.mjs --own-api` exit 2 with the pointer here.
- **2026-11-11, after the owner step:** all 18 asserting e2e suites PASS on gk (`dev-hosts.mjs test`; replays-ui RAN,
  screenshots read). Worker on the kiosk: OpenVINO + InsightFace loaded in 16.4 s, ~1 GB, `worker_status`
  `kiosk-plnv8vd` idle with a 17 s-old heartbeat, both SMB shares connected; `kiosk-regression.ps1`
  (`worker_regression.py`) ALL PASS there. Keys attack-tested from gk and the kiosk (`gk-keytest.ps1`).

## gk as the worker host (R-28 production = gk, nights; measured 2026-11-11)
- **Python on gk = the relocatable NuGet build** (`kiosk-setup.ps1 nuget -Root E:\SafeWatch`: zip, Authenticode-checked
  `python.exe` + `python312.dll`, no registry/PATH/launcher), venv `kiosk-setup.ps1 venv -Root E:\SafeWatch`, models in
  `E:\SafeWatch\models\ppe_openvino_model` and `E:\SafeWatch\insightface\models\buffalo_l` (`INSIGHTFACE_ROOT`: gk's C: is
  nearly full). Pushed with `push gk` (sha256-checked).
- **INCIDENT 2026-11-11 (reported to the user):** the python.org installer, run with `TargetDir=E:\SafeWatch\py312`, found
  gk's existing per-user Python 3.12.9 (`C:\Users\transfer\AppData\Local\Programs\Python\Python312`, base of
  `E:\UniThrift\venv-bridge` and PlatformIO; a live python, pid 46664, runs from it) and did a **MajorUpgrade in place to
  3.12.10**, ignoring TargetDir and every option. Checked after: 3.12.10 runs, its 34 packages still listed, the bridge venv
  starts (ssl/sqlite3/ctypes import), the running process untouched (it picks up 3.12.10 on its next restart). Left at
  3.12.10 pending the owner's call. The `python` step now refuses wherever a 3.12 is registered.
- `gk-engine-smoke.ps1`: 1.47 / 0.87 / 0.67 s/frame at OV_THREADS 2 / 4 / 6, RSS 0.88 GB, load 2–7 s (kiosk: 8.95 s at 2).
  gk's venv resolved newer packages than the kiosk's (openvino 2026.4.1, insightface 2.1, numpy 2.5; requirements use `>=`).

## Windows ssh traps found getting the e2e runner to work (2026-11-11)
- **ssh.exe whose stdout is a PIPE never exits** after the remote command ends. Measured on gk: same command, pipes =
  killed at 30 s, file handles = 0.5 s. `run-all.mjs runRemote()` and `media-crop.mjs` give ssh FILE handles.
- **Long output from a forced-command session arrives truncated and the session never closes** (13 or 2 of 25 lines);
  short replies always arrive. `vf-remote.ps1 suite` keeps the full output on vf (`D:\SafeWatchData\logs\remote-suite.out`)
  and returns only the verdict.
- **Fixture files belong on the API's machine:** `media-crop` places/clears its synthetic crop through the whitelisted
  `media-fixture put|clear` (fixed source and destination, no arguments).
- **The venv's python.exe is a launcher;** the real interpreter is its child. The kiosk watchdog and `worker status`
  measure both (the RAM cap had been watching a 3 MB launcher).

### vf (SafeWatch server): OWNER-RUN, privileged
`deploy/dev-hosts/vf-dev-access.ps1` holds every privileged change in one reviewable script (idempotent, `-Undo`
reverses it). Claude Code's safety check refused to add SSH keys there itself ("unauthorized persistence"), so the owner
runs it:
```
node tools/dev-hosts.mjs sync vf
ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatch\deploy\dev-hosts\vf-dev-access.ps1"
scp -3 unkno@100.73.32.85:D:/SafeWatchData/secrets/gk-e2e.env transfer@100.122.239.125:E:/SafeWatch/secrets/e2e.env
scp -3 unkno@100.73.32.85:D:/SafeWatchData/secrets/kiosk-worker.env unithrift-kiosk:C:/SafeWatch/secrets/worker.env
```
It: (1) adds three restricted keys to `administrators_authorized_keys`: gk tunnel and kiosk tunnel (`restrict,port-forwarding,
permitopen="127.0.0.1:3306"`: MySQL forward, nothing else) and gk control (`command=...vf-remote.ps1`: `restart-api` or
`suite access-requests-api.mjs`, nothing else); (2) creates local user `swworker` (not an admin, random password in
`D:\SafeWatchData\secrets\swworker.txt`, never printed); (3) shares `SafeWatchDevRec` (read) and `SafeWatchDevClips`
(change), swworker only; (4) a firewall rule blocking SMB from every tailnet address except the kiosk PC (Tailscale's own
`Tailscale-In` rule allows every port from the whole tailnet, so an allow rule alone restricts nothing); (5) writes the two
env files above from the dev API's `.env` (refuses unless it points at `safewatch_dev`).

**Learned while running it (2026-11-10/11):**
- **`restrict` does not stop commands.** With only `restrict,port-forwarding,permitopen=...`, the tunnel key ran `hostname`
  on vf as `unkno` (an admin). Both tunnel keys now carry `command="cmd /c echo SafeWatch dev: tunnel only"`; `ssh -N`
  never opens a session, so forwarding still works. Proven by `deploy/dev-hosts/gk-keytest.ps1` (and the same check
  from the kiosk): a command prints "tunnel only"; the MySQL forward opens; any other forward is "administratively
  prohibited"; the control key refuses `whoami` and runs `restart-api`.
- **The NetSecurity cmdlets are broken on vf:** `New-NetFirewallRule` creates the rule, then errors ("The requested
  object could not be found"); `Get-NetFirewallRule` lists nothing. Only `netsh advfirewall` works there. Earlier runs
  left 4 copies of the SMB block rule (all correct: TCP 445, block, kiosk excluded). The script is netsh-only now.
- **New-LocalUser caps -Description at 48 characters.**
- **Kiosk `C:\SafeWatch\keys`:** removing inheritance left `known_hosts` (which had only inherited entries) with NO
  permissions, so ssh failed "Permission denied ... Host key verification failed". Fixed with `icacls <file> /reset`.

Undo everything on vf: same ssh command with `-Undo`. On gk/kiosk: `dash stop all` / `worker stop`, then delete
`E:\SafeWatch` / `C:\SafeWatch` (and the kiosk's `C:\Users\my computer\.insightface`).
