# Continue: S3 session 10 (written 2026-11-11 23:4x, end of session 9)

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 9 table, registers) ·
deploy/PHYSICAL-TEST.md (§3-4 next) · deploy/prod-worker/README.md · docs/track/TRACK-RULES.md ·
deploy/dev-hosts/README.md. Open with the status line.

State (2026-11-11 23:4x): PRODUCTION RUNNING on vf, code 8af7f06 = S-3/S-4 + S-8 (CORS allowlist, constant-time key
compare) deployed with the owner's yes at 22:5x; 6 services Running; admin :4080 over Tailscale; teachers via the Quick
Tunnel (URL from prod-url.ps1: it changed again at that deploy). G8 seen: evil.example preflight ACAO * -> none, locally
and through the tunnel; anonymous /embeddings 401. gk night worker (checkout 624f262): alive at 22:42 and 23:33, same pids
after the production restart (it talks to MySQL via vf's sshd tunnel + SMB, never the API). Session 9 started at 22:42,
so the 06:00 window close has NOT been read yet.
Dev only (87715da, NOT in production): admin "Saved faces" + Remove in the student sheet (S2.3 undo path UI; signed
thumbnail for image sources only; teachers get no list); saved-faces-ui 13/13 on gk, shots read. e2e 26 suites, pytest 60.
Local commits since 37fbf94 are NOT pushed (push = a yes; repo is public, fixture data only).

1. Read-only on gk: did the 06:00 window close cleanly? Tail E:\SafeWatch\logs\prod-worker.log: "worker exited (0)"
   then "tunnel closed, shares disconnected"; prod-worker.err.log: the night-window exit line; `gk-prod-worker.ps1
   status`: not running, next run 19:00. Production Camera health (:4080, admin login: owner or ask): "AI worker off
   until 19:00". Write it into PROGRESS (G1 note: the teardown path is the last unseen part of the worker scripts).
2. Ask ONE yes (optional, low risk): deploy 87715da (Saved faces UI) to production: release vf --yes-production +
   prod-update.ps1 -Restart, no migrations, teacher URL changes again. Best done in the DAYTIME (outside 19:00-06:00)
   though the worker is unaffected either way. G8 after: as admin on :4080 a student sheet shows "Saved faces" (count =
   production rows via the API, read-only), /health 200, tunnel /login 200. Do NOT remove a real face as a test.
3. The physical test (PHYSICAL-TEST §3-4): camera + entrance region on the PRODUCTION admin, Pi per
   raspi-camera-agent/RASPI_SETUP.md (owner), a schedule, consenting volunteers first (S5.5). Next morning: replays,
   Unknowns named (R-12 backfills attendance).
4. Calibration on that footage only (S5.3 calibrate_*.py: SIMILARITY_THRESHOLD, MIN_FACE_PX, PPE per-class, presence
   frames, motion). Record every number moved.
5. Later: S1.2 route matrix (S2.2's last box), steel-toe run 2 (S4.6; uploads = yeses), S2 Supabase/Aiven leftovers,
   S-6 rest, S-2 dev config, named tunnel. Owner-only: R-3 make the repo private (S-7), S-9 Roboflow/Drive visibility.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only (pytest on the kiosk, e2e on gk). R-26: open
DESIGN decisions = do what you recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys,
tunnel, prod migrations, Kaggle, real footage on a shared PC): each its own explicit yes.
Traps: a laptop network drop leaves a half-written sync bundle on vf held by an orphaned sftp-server.exe ("too large to
be a .git file" at fetch): stop only that stale pid (never sshd: gk's production MySQL tunnel runs through it), delete
D:\SafeWatchData\safewatch.bundle. `api start` can say "already running" with http=down: use `api restart`. Write remote
PowerShell with the Write tool ($_ and \\ get eaten through bash); to wait on a gk build, poll
`node tools/dev-hosts.mjs on gk -- 'Get-Content E:\SafeWatch\logs\setup-build.log -Tail 3'` for "EXIT n" (a quoted
ssh Select-String loop matched nothing for 20 min). gk-test screenshots land in design/screenshots/e2e/<suite>/. The
worker's own log lines are in prod-worker.err.log (stderr). `release` refuses a dirty tree: commit docs first.

Fixture data only for anything committed (P1). Parse-check every .ps1, `bash -n` every .sh. A green suite is not a
screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
