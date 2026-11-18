# Continue: S7 session 6 (updated 2026-11-19 02:0x)

```
SafeWatch, S7 (sign-off + live testing), DEADLINE IS NEAR. Read CLAUDE.md, docs/PROGRESS.md (status line + the newest
rows: vf reboot recovery, duplicate student, camera filter, DYNAMIC split), docs/track/TRACK-RULES.md, then the S7
phase file. P2: every production write needs its own yes in THIS session; P1: repo public, never commit a real person.

State (2026-11-19 02:0x): production on vf + gk at 7d2ec8d. vf: all 7 prod services AUTO-START (API depends on MySQL84
+ MediaMTX); dashboards updates use `prod-update.ps1 -DashboardsOnly` (tunnels untouched = same URLs). Workers: ONE
SHARED QUEUE (JOB_QUEUE=shared, atomic claim, orphans re-queued every 120 s): vf (scans all cameras, ~0.7 s/frame) +
gk (scans camera 2, ~1.3 s/frame, crash backoff). Both cameras publish (EMEET = 1, DJI Pocket 3 = 2). Replays has a
camera filter. After a vf boot the vf worker logs 1045 until the API has logged in (self-heals).

Open, in order:
1. Measure the dynamic split after ~1 h: jobs done per worker (processing_jobs + worker logs), DJI lag (segment_end ->
   finished_at), queue length per camera. Offer the owner: 1-minute recorder files for camera 2 (a yes), re-aim DJI.
2. camera_1 files ~15 s each: MediaMTX 'detected drift ... resetting'. Investigate in dev before production.
3. Recognition: one person shows as several Unknowns + the named student -> calibration on this footage
   (scripts/calibrate_*.py / eval_video.py), thresholds move only on measured evidence.
4. Uncommitted WIP: low-latency HLS Live (LiveView twins, mediamtx.yml, vf-dev-media.ps1, live-api/live-ui):
   dev test (latency < 3.5 s, >= 15 fps), commit, then a yes. Stash it before any release.
5. Backlog: kiosk regression, faceless quarantine purge (owner confirms), DEMO.md + SIGNOFF refresh, rotate
   PROGRESS.md (> 400 lines), register camera-filter-ui in run-all (needs the vf-dev-twocam fixture).
End the session with the next continuation prompt pasted in chat (G7b).
```
