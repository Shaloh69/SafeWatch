# Continue: S3 session 11 (written 2026-11-13 04:1x, end of session 10)

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 10 table, registers) ·
deploy/prod-worker/README.md · deploy/PHYSICAL-TEST.md · docs/track/TRACK-RULES.md · deploy/dev-hosts/README.md.
Open with the status line. DEADLINE IS NEAR (user, 2026-11-13): build what the thesis demo needs first.

State (2026-11-13): PRODUCTION RUNNING on vf at 6c1128d (owner yes): Saved faces, S-12, S-13, matrix fixes, and a
TEMPORARY public Admin Console URL (SafeWatchTunnelAdmin -> proxy public-admin 127.0.0.1:8081; owner asked, for self-
testing; turn off with prod-services.ps1 -Action public-admin-off when testing ends). Both URLs: prod-url.ps1. G8 seen
after deploy: 7 services Running, /health 200, teacher URL refuses admin login 404, admin URL wrong creds 401, prod
MediaMTX dev paths gone. Local commits up to 3ee8e91 are NOT pushed (push = a yes). Owner is testing by hand; cameras
later. Full e2e on gk: 26 asserting PASS. vf dev .env has NO MediaMTX URL (dev = "Recorder unreachable", by design).
gk night worker: the first 2 nights its watchdog stopped it on gk's low free RAM (01:00, 23:50) with no restart; the
RESUME fix is released on gk (660a063) and first runs 11-13 19:00. Owner sets up the Pi later.

1. G1 (read-only, morning 11-14 or later): the night-worker RESUME fix is RELEASED on gk (660a063, owner yes). Read
   `gk-prod-worker.ps1 status` + E:\SafeWatch\logs\prod-worker.log: after a "[watchdog] stopped worker ... (low-free-ram)"
   expect "stopped for RAM ... waiting" then "resumed after RAM stop (n/6)" (or "window closed while waiting"), and a
   real exit code; or a clean night to 06:00 "worker exited (0)". Write it in PROGRESS (closes G1).
2. Fix whatever the owner finds while testing production by hand (reproduce in dev first; each production deploy =
   its own yes). Ask whether to turn the public admin URL off.
3. If the thesis needs ABSENT students: R-1 class roster (schedule_students, DECIDED 2026-11-09, never built): migration
   + admin "assign students to a class" + attendance summary absent list. Ask the owner first whether it is in scope.
4. Physical test (owner): camera + entrance region on PRODUCTION admin, Pi per raspi-camera-agent/RASPI_SETUP.md, a
   schedule, consenting volunteers. Then calibration on that footage only (S5.3). S4 steel-toe run 2 = Kaggle yes.
5. S7 sign-off docs: Documentation.md against the final code, docs/SIGNOFF.md (registers, every FAILED/DEFERRED item).
   Many open S3/S7 boxes are legacy frame-path / pm2 items superseded by R-14 / NSSM: rule them, don't build them.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations,
Kaggle, real footage on a shared PC): each its own explicit yes.
Traps: on vf, production runs NEXT TO dev: before any process stop, check the pid's parent/port (dev-stack is fixed;
anything else is not). Auto mode refuses reading production logs: respect it. A half-written sync bundle on vf
("too large to be a .git file"): stop only that stale sftp-server pid, delete D:\SafeWatchData\safewatch.bundle.
Write remote PowerShell with the Write tool; poll gk builds via `on gk -- 'Get-Content
E:\SafeWatch\logs\setup-build.log -Tail 3'` for "EXIT n". run-all marks route-matrix-api fresh (the access-request
form allows 5 posts/h per IP). `release` refuses a dirty tree: commit docs first.

Fixture data only for anything committed (P1). Parse-check every .ps1. A green suite is not a screen PASS. End with
the phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
