# Continue: S3 session 11 (written 2026-11-13 04:1x, end of session 10)

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 10 table, registers) ·
deploy/prod-worker/README.md · deploy/PHYSICAL-TEST.md · docs/track/TRACK-RULES.md · deploy/dev-hosts/README.md.
Open with the status line. DEADLINE IS NEAR (user, 2026-11-13): build what the thesis demo needs first.

State (2026-11-13 04:1x): PRODUCTION RUNNING on vf at 8af7f06 (6 services). Local commits NOT pushed and NOT in
production: 87715da (admin Saved faces), d1badf9 (S-12: teachers get face thumbnails only for their own students),
260949e (S-13: dev API drove the PRODUCTION MediaMTX -> ownership guard MEDIAMTX_RECORD_ROOT; dev-stack.ps1 matched
production's NSSM API and my api stop/restart killed it 3-4x on 11-12 00:17-00:35, fixed + installed on vf),
def6946 (S1.2 route matrix, 55 routes, 263/263 on vf; login 400, enroll-face 503). Full e2e on gk: 26 asserting PASS.
vf dev .env has NO MediaMTX URL now (dev = "Recorder unreachable", by design). Prod MediaMTX still holds 2 dev runtime
paths (camera_1 record=True, camera_2) with no publisher: dropped by the next production restart.
gk night worker: NEVER reached 06:00. Its watchdog stopped it on gk's low free RAM (11-12 01:00 2.8 GB free, 11-12 23:50
3.1 GB free; limit 3.2 GB; worker itself 0.16-0.63 GB) and nothing restarts it until 19:00.

1. Build (dev): worker RESUME inside the window. gk-prod-worker-run.ps1 / watchdog: after a RAM stop, wait, and restart
   the worker when free RAM is back above the start floor (4.5 GB) while still inside 19:00-06:00 (still yield first;
   never below the floor); log the real exit code ("worker exited ()" is empty). Test on the kiosk/gk dev paths first
   (a fake low-RAM threshold), G8 named before: a log line "resumed after RAM stop" inside the window. Then
   `release gk --yes-production` = its own yes.
2. Ask ONE yes, daytime: deploy def6946 (or later HEAD) to production: release vf --yes-production + prod-update.ps1
   -Restart. No migrations. G8 after: /health 200, :4080 admin login, a teacher's /api/students has name-only rows for
   other classes (S-12, read-only), dev paths gone from prod MediaMTX config, teacher tunnel /login 200 (URL changes).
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
