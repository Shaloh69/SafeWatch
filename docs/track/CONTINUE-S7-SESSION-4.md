Read: CLAUDE.md (architecture section: live view now ALLOWED, R-14 amended 2026-11-17) · docs/PROGRESS.md (status line,
S7 session 2 table) · camera-relay-pc/README.md · deploy/prod-worker/README.md. Open with the status line.
DEADLINE IS NEAR: build what the thesis demo needs first.

State (2026-11-17 ~05:30): PRODUCTION at 3f9fc47 on vf, owner self-testing. Teacher URL (changed at the 05:2x deploy):
prod-url.ps1; public admin URL unchanged. Live view (Replays -> Live | Recordings) is in production: HLS 127.0.0.1:8888
proxied by /api/live with the login; admin all cameras, teacher own class cameras in the window. Self-test: subject
SWTEST, Demo Teacher (teacher.demo@safewatch.test, password in D:\SafeWatchData\secrets\prod-test-teacher.txt), camera 1
"EMEET entrance", all-day sessions 11-17..23. Relay PC desktop-0eu8dnd (100.66.99.34, user lenovo, ssh with the laptop
key; cmd.exe ONLY for humans there: give single-line commands) runs logon task SafeWatchRelay-camera-1 (EMEET mjpeg 1080p,
h264_qsv, 3M). Recorder: 5-minute segments. gk worker: WORKER_WINDOW=06:00-06:00 (all day, owner, while testing; undo =
19:00-06:00 from prod-worker.env.bak-20261117 + stop/start + schedule-install). EcoCharge OFF on gk (undo:
E:\SafeWatch\ops\gk-ecocharge-on.ps1). Dev: vf runs a DEV MediaMTX (deploy/dev-hosts/vf-dev-media.ps1; dev .env points at
it). Nothing pushed (remote main 69f7cbc).

1. Relay stall watchdog (found in the deploy: an ffmpeg started while the recorder was down hung 5 min and never
   published). Plan: relay.ps1 runs ffmpeg with -progress <file> and kills it when the file is stale > 30 s (catches input
   AND output hangs); test on gk with a TCP listener that accepts and never answers (must log "stalled" and restart);
   then copy to the relay PC (camera relay = production: a yes). Also: prod-services start order MediaMTX before API.
2. Owner's findings from self-testing (walk past the EMEET; replays ~5-8 min later; name yourself in Unknowns).
3. DJI as camera 2 when connected (webcam mode): env file + install on the relay PC; release gk with 5db56b6 (two-camera
   attendance fix) BEFORE a two-camera class is processed (a yes); kiosk-regression for 5db56b6 when the kiosk is back.
4. After testing: worker window back to nights? (owner), public admin URL off? (owner), test sessions/teacher cleanup.
5. Demo-day runbook docs/DEMO.md; SIGNOFF refresh (live view, relay PC, recorder fix).

User rules: NOTHING runs on the laptop (R-30). R-26: design calls = do what you recommend, inform after. P2/G11:
production changes, push, the camera relay, vf shares/firewall/keys, tunnel, prod migrations, Kaggle: each its own yes.
Traps: remote PowerShell = write a .ps1 and scp it; ErrorActionPreference=Stop turns harmless native stderr (net use)
into a fatal error; Start-Process children die with the ssh session (use WMI Create); PowerShell 5.1 passes a JSON array
as ONE pipeline object (foreach over it); MediaMTX HLS child URLs need their ?session= query; run-all --only rejects
unknown names now. Fixture data only for anything committed (P1). End with PROGRESS updated + this continuation pasted.
