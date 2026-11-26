# Continue: S7 session 7 (updated 2026-11-26 23:4x)

```
SafeWatch, S7 (sign-off + live testing), DEADLINE IS NEAR (defence). Read CLAUDE.md, docs/PROGRESS.md (status line +
the newest rows: proxy leak, sheet per-item PPE, defence report, PPE majority rule), docs/track/TRACK-RULES.md, then the
S7 phase file. P2: every production write needs its own yes in THIS session; P1: repo public, never commit a real person.
R-30: never start a server on the laptop (not even `require('./proxy.js')`): tests run on gk.

State (2026-11-26 23:4x): production vf + gk at 6f35890: delete students (admin + own-class teacher, erases everything),
repeating classes (weekdays until a date / end of semester; semesters in Settings, migration r2 applied), classes of
different instructors may share the entrance camera (worker: roster first, else latest-started class; concurrent
teachers see + name the Unknowns), confidence % on every replay box. proxy.js leak fixed (ea9f0ed). All 8 vf services AUTO-START; dashboards update with
`prod-update.ps1 -DashboardsOnly` (tunnel URLs unchanged: teacher <quick-tunnel-url>,
admin <quick-tunnel-url>, Tailscale http://100.73.32.85:4080).
Workers: ONE shared queue (vf scans all, gk camera 2). PPE verdict = per-item MAJORITY (48 past events re-scored,
backup D:\SafeWatchData\backups\rescore-ppe-20261119.json). Detail sheet: per item Worn / Missing / Not seen from the
selected walk-by. Defence report: D:\SafeWatchData\defense\SafeWatch-PPE-Model-Report.pdf (scripts/report/defense_report.py;
production numbers in D:\SafeWatchData\defense\prod_stats.json, refresh them read-only before regenerating).

Open, in order:
1. Watch the proxy fix: on vf, node connection counts (proxy + prod API) stay in the tens and the non-paged pool stays
   ~1 GB after a day of use (Get-NetTCPConnection per node pid; Win32_PerfFormattedData_PerfOS_Memory). If TcDM/AfdB
   grow again, read pool tags (pooltags.ps1 pattern) before restarting anything.
2. Measure the dynamic worker split (jobs per worker, DJI lag, queue per camera); offer 1-minute files for camera 2.
3. camera_1 files ~15 s each (MediaMTX 'detected drift ... resetting'): investigate in dev.
4. Recognition calibration on footage from the final camera position (one person -> several Unknowns); thresholds move
   only on measured evidence. Move cameras to the door first (owner).
5. Uncommitted WIP: low-latency HLS Live (LiveView twins, mediamtx.yml, vf-dev-media.ps1, live-api/live-ui): dev test,
   commit, then a yes. Stash it before any release.
6. Backlog: kiosk regression, faceless quarantine purge (owner confirms), DEMO.md + SIGNOFF refresh, rotate PROGRESS.md
   (> 400 lines), register camera-filter-ui / ppe-items-ui in run-all.
End the session with the next continuation prompt pasted in chat (G7b).
```
