# Continue: S3 session 12 (written 2026-11-13, end of session 11)

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 11 + 10b tables, registers) ·
deploy/prod-worker/README.md · deploy/PHYSICAL-TEST.md · docs/track/TRACK-RULES.md · deploy/dev-hosts/README.md.
Open with the status line. DEADLINE IS NEAR (user, 2026-11-13): build what the thesis demo needs first.

State (2026-11-13): PRODUCTION RUNNING on vf at 9e03966 (owner yes): R-1 class roster (migration r1 applied on prod,
16 -> 17 tables; per-session class lists, roll with absentees on Database/Attendance in both apps, admin class-list
editor in the Schedules sheet, CSV ABSENT rows) + Saved faces, S-12, S-13, and a TEMPORARY public Admin Console URL
(SafeWatchTunnelAdmin; owner keeps it on for self-testing; off = prod-services.ps1 -Action public-admin-off). Both URLs
CHANGED at the 11-13 restart: prod-url.ps1. Production has NO class lists yet (the admin sets them per session; a new
session of the same class copies the latest list). G8 seen after deploy: 7 services Running, /health 200, :4080 200,
anonymous roster/summary routes 401 through both public URLs, teacher URL admin login 404. Full e2e on gk: 28
asserting suites PASS (+ replays probe). No local commit since 37fbf94 is pushed (push = a yes). Kiosk was offline
(ssh timeout) on 11-13: not needed unless pytest/worker runs.

1. G1 (read-only, 11-14 morning or later): gk night worker's FIRST live night with the RESUME fix (660a063). Read
   `gk-prod-worker.ps1 status` + E:\SafeWatch\logs\prod-worker.log: after "[watchdog] stopped worker ... (low-free-ram)"
   expect "stopped for RAM ... waiting" then "resumed after RAM stop (n/6)" (or "window closed while waiting") with a
   real exit code; or a clean night to 06:00 "worker exited (0)". Write it in PROGRESS (closes G1).
2. Fix whatever the owner finds testing production by hand (reproduce in dev first; each production deploy = its own
   yes). Ask whether to turn the public admin URL off. Suggest the owner sets a class list in Schedules (admin) to try
   the roll on production.
3. Physical test (owner): camera + entrance region on PRODUCTION admin, Pi per raspi-camera-agent/RASPI_SETUP.md, a
   schedule WITH a class list, consenting volunteers. Then calibration on that footage only (S5.3). S4 steel-toe run 2 =
   Kaggle yes.
4. S7 sign-off docs: Documentation.md truth pass against the final code (roster now included), docs/SIGNOFF.md
   (registers, every FAILED/DEFERRED item, every uncalibrated threshold, run vs inspected). Many open S3/S7 boxes are
   legacy frame-path / pm2 / Docker items superseded by R-14 / NSSM: rule them, don't build them. S7.2 "S3 schema
   changes with a written rollback": r1 done (prod-migrate -Rollback r1); D-9 recurrence (R-2) was never built.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations,
Kaggle, real footage on a shared PC): each its own explicit yes.
Traps: on vf, production runs NEXT TO dev: before any process stop, check the pid's parent/port (dev-stack is fixed;
anything else is not). vf's ssh shell is PowerShell (chain with `;`, not `&`). Auto mode refuses reading production
logs: respect it. A half-written sync bundle on vf ("too large to be a .git file"): stop only that stale sftp-server
pid, delete D:\SafeWatchData\safewatch.bundle. Write TSX and remote PowerShell with Write/Edit, never a heredoc. Poll
gk builds via `on gk -- 'Get-Content E:\SafeWatch\logs\setup-build.log -Tail 3'` for "EXIT n" (a background loop).
New API code that reads a new table = migrate production FIRST. run-all prints only PASS/FAIL lines per suite.
`release` refuses a dirty tree: commit docs first.

Fixture data only for anything committed (P1). Parse-check every .ps1. A green suite is not a screen PASS. End with
the phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
