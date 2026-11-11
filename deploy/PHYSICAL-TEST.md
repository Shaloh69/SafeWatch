# SafeWatch: running the first full physical test

The test: a real camera at the workshop door, students walking past during a real class, and the next morning
replays with boxes, attendance and PPE on the dashboards. Everything below the line marked **YES** changes a live
system and needs the owner's explicit yes for that step (P2). Commands run from the laptop unless they say otherwise.

```
camera ─RTSP─> Pi (relay.sh) ─Tailscale─> vf MediaMTX :8554  ──records class windows only──> D:\SafeWatchData\media\recordings
                                                                                                  │ SMB (read)
 dashboards (admin :4080 tailnet, teachers via Quick Tunnel) <── vf API :4001 <── MySQL ──── gk worker, 19:00–06:00
                                                                    ▲ clips/crops via SMB (write) ─┘
```

## 0. Already done and verified in dev (2026-11-11)
Recording window (S3.0a), watcher + size hold over SMB, offline worker (events, clips, box JSON, D-16 per-person
PPE, D-23, R-12 naming backfill), replays UI, Socket.IO auth (S-1), night window + Camera health, Pi relay command
against a real MediaMTX, migration script rehearsed on the dev DB. 23 e2e suites, pytest 54, node 24.

## 1. Production code + database (vf)
1. **YES (release).** `node tools/dev-hosts.mjs release vf --yes-production` (committed HEAD into `D:\SafeWatchProd`).
2. **YES (update).** On vf: `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-update.ps1` (npm ci + both builds).
3. On vf: `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-migrate.ps1` (DRY RUN: expect s30b, s37, s38, s39 MISSING).
4. **YES per migration.** `... prod-migrate.ps1 -Apply -Only s30b,s37,s38,s39`. Rollback: `-Rollback <id>` (see the script).
5. **YES (start).** `powershell -File D:\SafeWatchProd\deploy\server-pc\prod-services.ps1 -Action start`, then
   `prod-url.ps1` for the teachers' Quick Tunnel URL (it changes on every restart).

## 2. Production worker on gk (R-28: nights)
6. **YES (owner runs, elevated on vf).** `ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatch\deploy\prod-worker\vf-prod-access.ps1"`
   (user `swprod`, shares `SafeWatchRec` read + `SafeWatchClips` change, one SMB rule for both worker PCs, env file).
   Then copy the env file: `scp -3 unkno@100.73.32.85:D:/SafeWatchData/secrets/gk-prod-worker.env transfer@100.122.239.125:E:/SafeWatch/secrets/prod-worker.env`
7. **YES (release).** `node tools/dev-hosts.mjs release gk --yes-production` (code into `E:\SafeWatch\prod`).
8. **YES (persistent on a guest PC).** On gk: `E:\SafeWatch\prod\deploy\prod-worker\gk-prod-worker.ps1 schedule-install`
   (daily at the window start; `schedule-remove` undoes it). `status` shows window, schedule, checkout, free RAM.

**Status 2026-11-11:** steps 1–8 DONE (owner's yeses). Step 6 needed a fix for ghost firewall rules on vf (see
`deploy/prod-worker/README.md` "Gotchas"); step 8's task ran its first night on 2026-11-11 (19:00: tunnel, shares, engines, heartbeat seen). The S-3/S-4
teacher-scope fix is in production since 17:4x that day (`0f607f3`), the S-8 CORS/key fix since 22:5x (`8af7f06`); the teacher
Quick Tunnel URL changes on every such restart (`prod-url.ps1`).

## 3. Camera + Pi
9. Admin Console → Cameras: add the camera (its RTSP URL; the id is used by the Pi). Draw the **entrance region** on
   the floor where people walk in (Cameras → region editor). Mount per S5.2: at the door, students walking TOWARD the
   camera, faces large enough (aim ≥ 50 px wide at the walkway: the identity gate's current minimum), shutter ≥ 1/250 s.
10. **The Pi (owner, physical).** `raspi-camera-agent/RASPI_SETUP.md`: Tailscale, `install.sh`, `camera-<id>.env`,
    `systemctl enable --now safewatch-camera-relay@<id>`. Camera health should show the camera publishing.

## 4. The class
11. Admin Console → Schedules: a class on that camera (recording starts at start minus 30 min, R-10). Teachers'
    accounts exist (Instructors). For the thesis metric use consenting volunteers first (S5.5 protocol).
12. During the class: Camera health → recorder reachable, camera publishing, class window "in session".
13. After 19:00: the worker runs (Camera health: "AI worker processing footage"); next morning Replays show one clip per
    walk-by, Unknowns wait for a teacher to name them from the preview (naming fills that class's attendance, R-12).

## 5. What this first test measures (and what stays uncalibrated until it does)
- Thresholds (`SIMILARITY_THRESHOLD`, `MIN_FACE_PX`, PPE per-class confidence, presence frames, motion) move ONLY with
  `calibrate_*.py` on this footage (CLAUDE.md). Expect missed identities if faces are under 50 px (D-18: a walkway crop
  at det_size 640 doubles face pixels for no CPU; built behind a switch once measured).
- Processing speed on gk at night (estimate ~45 min–1 h per class with 10 min of walk-by motion).
- Steel-toe calls are weak on coverall wearers (R-27, precision 0.44); run 2 of the model fixes that (S4.6).

## Undo, in reverse
`gk-prod-worker.ps1 schedule-remove` · `vf-prod-access.ps1 -Undo` · `prod-services.ps1 -Action stop` ·
`prod-migrate.ps1 -Rollback <id>` (refuses to drop tables with rows unless -Force) · the Pi: `RASPI_SETUP.md` §6.
