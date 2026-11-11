# Continue: S3 session 9 (written 2026-11-11, end of session 8)

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 8 table, registers) ·
deploy/PHYSICAL-TEST.md (§3-4 next) · deploy/prod-worker/README.md · docs/track/TRACK-RULES.md ·
deploy/dev-hosts/README.md. Open with the status line.

State (2026-11-11 night): PRODUCTION RUNNING on vf, code 0f607f3 (S-3/S-4 teacher-scope fix deployed with the owner's
yes; 6 services; admin :4080 over Tailscale; teachers via the Quick Tunnel, URL from prod-url.ps1, it changed at that
deploy). gk night worker: first scheduled run SEEN 19:00 (task result 0; tunnel + both SMB shares under S4U with
explicit net use creds; OpenVINO + buffalo_l 4.2 s, RSS ~1 GB; production DB; heartbeat gk-gklhcri) -> G1 = 0.
Session 8 also: services/access.js (teacher = own schedules / own-or-classless Unknowns / own students = enrolled by
them or CAMERA-seen in their class; manual marks grant nothing; possible-match link allowed; 409 on re-naming;
first enroller kept; admin list/delete of one face embedding), attendance summary + GET /schedules/:id scoped;
S-8 (CORS_ORIGINS allowlist, AIserver CORS removed, constant-time key compare) fixed in dev at 5ddb7b0, NOT deployed.
e2e 25 suites (teacher-scope-api 31, cors-key-api 12; camera-health suites now time-of-day independent), pytest 60.
Local commits since 37fbf94 are NOT pushed (push = a yes; repo is public, fixture data only).

1. Read-only on gk: did the 06:00 window close cleanly? Tail E:\SafeWatch\logs\prod-worker.log: "worker exited (0)"
   then "tunnel closed, shares disconnected"; prod-worker.err.log: the night-window exit line; `gk-prod-worker.ps1
   status`: not running, next run 19:00. Production Camera health (:4080, admin login: owner or ask): "AI worker off
   until 19:00". Write it into PROGRESS.
2. Ask ONE yes: deploy S-8 to production (release vf --yes-production + prod-update.ps1 -Restart; no migrations;
   production is same-origin so the dashboards are unaffected; teacher URL changes again). G8 after: anonymous
   OPTIONS from https://evil.example to 127.0.0.1:4001 -> no Access-Control-Allow-Origin; /health 200; :4080 200;
   tunnel /login 200.
3. The physical test (PHYSICAL-TEST §3-4): camera + entrance region on the PRODUCTION admin, Pi per
   raspi-camera-agent/RASPI_SETUP.md (owner), a schedule, consenting volunteers first (S5.5). Next morning: replays,
   Unknowns named (R-12 backfills attendance).
4. Calibration on that footage only (S5.3 calibrate_*.py: SIMILARITY_THRESHOLD, MIN_FACE_PX, PPE per-class, presence
   frames, motion). Record every number moved.
5. Later: S1.2 route matrix (S2.2's last box), an admin "remove this face" button for the new embeddings API,
   steel-toe run 2 (S4.6; uploads = yeses), S2 Supabase/Aiven leftovers, S-6 rest, S-2 dev config, named tunnel.
   Owner-only: R-3 make the repo private (S-7), S-9 Roboflow/Drive visibility.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only (pytest on the kiosk, e2e on gk). R-26: open
DESIGN decisions = do what you recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys,
tunnel, prod migrations, Kaggle, real footage on a shared PC): each its own explicit yes.
Traps (new this session): a laptop network drop leaves a half-written sync bundle on vf held by an orphaned
sftp-server.exe ("too large to be a .git file" at fetch): list sftp-server/scp processes on vf, stop only the stale
pid (never sshd: gk's production MySQL tunnel runs through it), delete D:\SafeWatchData\safewatch.bundle. dev-hosts
`api start` can say "already running" with http=down: use `api restart`. Write remote PowerShell with the Write tool
($_ and \\ get eaten through bash). The worker's own log lines are in prod-worker.err.log (stderr).

Fixture data only for anything committed (P1). Parse-check every .ps1, `bash -n` every .sh. A green suite is not a
screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
