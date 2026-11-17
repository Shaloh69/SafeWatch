Read: CLAUDE.md (architecture: live view ALLOWED; detection: NO FACE = NO RECORD, both owner 2026-11-17) ·
docs/PROGRESS.md (status line, S7 session 2 table) · camera-relay-pc/README.md. Open with the status line.
DEADLINE IS NEAR: build what the thesis demo needs first.

FIRST: PROGRESS.md is at 400 lines (the limit): rotate the S3 session 9-11 + S7 session 1/1b tables and the old session
log entries to docs/progress-log/2026-11.md (one-line pointers), keep the S7 session 2 table.

State (2026-11-17 ~22:00): PRODUCTION on vf at 3f9fc47 (API/dashboards: live view) + gk worker d34e480 (two-camera
attendance fix + no-face-no-record), ALL DAY window (06:00-06:00) while the owner tests. Two cameras live through the
relay PC desktop-0eu8dnd (100.66.99.34, user lenovo; humans there can only use cmd.exe -> give ONE-LINE commands):
camera 1 "EMEET entrance" + camera 2 "DJI Pocket 3 entrance" (Pocket 3 in USB webcam mode, mjpeg 1080p30 + h264_qsv;
ENCODER=copy does NOT work for it), logon tasks SafeWatchRelay-camera-1/2 with the new STALL WATCHDOG (-progress,
45 s). Test class "SafeWatch Test" on cameras [1,2] daily 11-17..23 00:00-23:59; Demo Teacher teacher.demo@safewatch.test
(password D:\SafeWatchData\secrets\prod-test-teacher.txt). URLs: prod-url.ps1 (teacher URL changed 05:2x). Faceless
events removed (64; backup D:\SafeWatchData\backups\faceless-events-20261117.json, files in
D:\SafeWatchData\quarantine\faceless-20261117: purge after the owner confirms). Production outage today: the relay PC was
shut down from the Start menu 05:32-20:24 -> no recording all day; keep it ON and logged in. Nothing pushed.

1. Owner's findings from self-testing; two-camera walk-bys: check one person seen by both cameras = ONE attendance row
   (the 5db56b6 rule, now live) in SQL; kiosk-regression for it when the kiosk is back (ssh timeout so far).
2. prod-services.ps1: start MediaMTX BEFORE the API (today the camera path came back only on the scheduler's retry).
3. Purge the quarantine after the owner confirms; API events shape(): label kind 'faceless' if any appears (none should).
4. After testing (owner): worker window back to nights? public admin URL off? test sessions/teacher cleanup; EcoCharge on
   gk back on? (E:\SafeWatch\ops\gk-ecocharge-on.ps1).
5. Demo-day runbook docs/DEMO.md; SIGNOFF refresh (live view, relay PC, recorder fix, no-face rule, camera 2).

User rules: NOTHING runs on the laptop (R-30). R-26: design calls = do what you recommend, inform after. P2/G11:
production changes, push, the camera relay, vf shares/firewall/keys, tunnel, prod migrations, Kaggle: each its own yes.
Traps: write remote PowerShell as a .ps1 + scp; never `| tail && next` (hides the exit: read ${PIPESTATUS} or redirect);
a stale sftp-server of OUR transfer blocks release (stop only that pid, delete the bundle); ErrorActionPreference=Stop
turns harmless native stderr fatal; Start-Process children die with the ssh session (WMI Create); PowerShell 5.1 passes a
JSON array as ONE pipeline object; MediaMTX HLS child URLs need ?session=. Fixture data only for anything committed (P1).
End with PROGRESS updated + this continuation pasted.
