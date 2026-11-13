Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S7 session 1 + S3 session 11 tables, registers) ·
docs/SIGNOFF.md · deploy/prod-worker/README.md · deploy/PHYSICAL-TEST.md · docs/track/TRACK-RULES.md.
Open with the status line. DEADLINE IS NEAR (user, 2026-11-13): build what the thesis demo needs first.

State (2026-11-13 evening): PRODUCTION RUNNING on vf at 9e03966 (R-1 class roster, Saved faces, S-12, S-13) with the
TEMPORARY public Admin Console URL ON (owner keeps it for self-testing; off = prod-services.ps1 -Action
public-admin-off). URLs: prod-url.ps1. S7 session 1 (docs only) DONE: Documentation.md + README rewritten against
9e03966, docs/SIGNOFF.md first issue (registers, FAILED/DEFERRED, 18 uncalibrated thresholds, run vs inspected),
AUDIT_LOG entry, DEPLOYMENT.md + SETUP.md moved to docs/predated/, S7 10/10, S3 legacy boxes ruled (open by design:
D-2, D-8, D-10; D-9 recurrence not built). Owner found nothing in production yet. FOUND: remote main is still 69f7cbc
(2026-08-02): none of the 160+ later commits were ever pushed (push = a yes; repo is public, S-7 open).

1. G1 (read-only, 11-14 morning or later): gk night worker's FIRST live night with the RESUME fix (660a063). Read
   `gk-prod-worker.ps1 status` + E:\SafeWatch\logs\prod-worker.log: after "[watchdog] stopped worker ... (low-free-ram)"
   expect "stopped for RAM ... waiting" then "resumed after RAM stop (n/6)" (or "window closed while waiting") with a
   real exit code; or a clean night to 06:00 "worker exited (0)". Write it in PROGRESS + SIGNOFF §1 (closes G1).
2. Fix whatever the owner finds testing production (reproduce in dev first; each production deploy = its own yes).
   Ask again about the public admin URL. Suggest setting a class list in Schedules to try the roll on production.
3. Demo-day runbook (owner's second choice on 11-13): docs/DEMO.md: what to show per page, in order, with which data,
   and the fallback if camera/Pi/gk fail (e.g. a recorded fixture class on dev). Ask the owner whether the demo runs on
   production or dev data, and whether photo enrollment (needs AIserver, 503 in production) must work for it.
4. Physical test (owner): camera + entrance region on PRODUCTION admin, Pi per raspi-camera-agent/RASPI_SETUP.md, a
   schedule WITH a class list, consenting volunteers. Then calibration on that footage only (S5.3); refresh SIGNOFF.
   S4 steel-toe run 2 = Kaggle yes.
5. Owner actions to remind: S-7 (make the GitHub repo private, then an anonymous ls-remote must fail), S-9 (Roboflow
   project + Drive folder links), the old Supabase buckets (S-6 legacy).

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations,
Kaggle, real footage on a shared PC): each its own explicit yes.
Traps: on vf, production runs NEXT TO dev: before any process stop, check the pid's parent/port. vf's ssh shell is
PowerShell (chain with `;`). Auto mode refuses reading production logs: respect it. A half-written sync bundle on vf
("too large to be a .git file"): stop only that stale sftp-server pid, delete D:\SafeWatchData\safewatch.bundle. Write
TSX and remote PowerShell with Write/Edit, never a heredoc. Poll gk builds via `on gk -- 'Get-Content
E:\SafeWatch\logs\setup-build.log -Tail 3'` for "EXIT n". New API code that reads a new table = migrate production
FIRST. `release` refuses a dirty tree: commit docs first. Docs: never bake a live IP/hostname into a doc
(REPO-HYGIENE rule 5); check every doc claim against code before committing.

Fixture data only for anything committed (P1). Parse-check every .ps1. A green suite is not a screen PASS. End with
the phase report, PROGRESS updated, and the next continuation pasted in a code block.
