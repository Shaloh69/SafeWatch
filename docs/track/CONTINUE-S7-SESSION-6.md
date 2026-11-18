# Continue: S7 session 6 (written 2026-11-18 23:4x)

```
SafeWatch, S7 (sign-off + live testing), DEADLINE IS NEAR. Read CLAUDE.md, docs/PROGRESS.md (status line + the
"vf rebooted by accident" row), docs/track/TRACK-RULES.md, then the S7 phase file. P2: every production write needs
its own yes in THIS session; P1: repo public, never commit a real person.

State (2026-11-18 23:4x): production on vf runs 9644cf1 (+9ac14e7 files); all 7 prod services AUTO-START now (API
depends on MySQL84 + MediaMTX); workers: vf NSSM SafeWatchWorker (camera 1) + gk run script 3460c24 (camera 2, crash
backoff 60->600 s, 60 in a row). After a vf boot the vf worker logs 1045 Access denied until the API has logged in
(caching_sha2 cold cache + ssl_disabled): it recovers by itself; a code fix (let it negotiate TLS) is optional.
URLs change on each tunnel restart: read them with deploy/server-pc/prod-url.ps1 on vf.

Open, in order:
1. camera_2 (DJI Osmo Pocket 3) not publishing since 11-18 19:46: PnP 'OsmoPocket3' Unknown on the relay PC
   (100.66.99.34) -> owner turns it on / replugs in webcam mode; confirm camera_2 ready + new files.
2. camera_1 files ~15 s each: MediaMTX 'detected drift ... resetting' (relay timestamps vs wall clock). Investigate
   in dev (relay ffmpeg -use_wallclock_as_timestamps / -r on the relay PC) before touching production.
3. Uncommitted WIP: low-latency HLS Live (LiveView twins, mediamtx.yml, vf-dev-media.ps1, live-api/live-ui):
   dev test (latency < 3.5 s, >= 15 fps), commit, then a production yes. Stash it before any release.
4. After the owner moves the cameras to the door: read skip reasons, then calibrate (eval_video.py) on that footage.
5. Backlog: two-camera attendance in SQL, kiosk regression, purge the faceless quarantine after the owner confirms,
   DEMO.md + SIGNOFF refresh, rotate PROGRESS.md (> 400 lines).
End the session with the next continuation prompt pasted in chat (G7b).
```
