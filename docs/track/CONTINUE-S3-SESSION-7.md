# Continue: S3 session 7 (written 2026-11-11 at the end of S3 session 6)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 6 table, G1, OPEN RULINGS) ·
deploy/PHYSICAL-TEST.md (ordered production steps, every YES marked) · deploy/prod-worker/README.md ·
docs/track/TRACK-RULES.md · deploy/dev-hosts/README.md. Open with the status line.

State (2026-11-11): development for the first full physical test is DONE and PRODUCTION IS RUNNING on vf (owner's yes:
code 0bcdc71 via `release vf`, prod-update, migrations s30b/s37/s38/s39 applied (16 tables), all 6 services Running,
admin :4080 + teacher Quick Tunnel answering; the tunnel URL changes on every restart: prod-url.ps1). Full e2e 22/22
asserting PASS. D-18 FACE_CROP=persons measured on 0084 and made the default (2b320d4).
G1 = 1: the gk production worker scripts are unrun. They wait for the OWNER to run, elevated on vf:
  ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatch\deploy\prod-worker\vf-prod-access.ps1"
  scp -3 unkno@100.73.32.85:D:/SafeWatchData/secrets/gk-prod-worker.env transfer@100.122.239.125:E:/SafeWatch/secrets/prod-worker.env

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations, Kaggle,
real footage on a shared PC): each its own explicit yes. The owner's yeses of 2026-11-11 covered: prod code + 4
migrations, start production, gk night worker (release gk + schedule-install), 0084 on gk (done, deleted).
Rulings: R-27 steel-toe; R-28 PRODUCTION worker = gk, nights (WORKER_WINDOW 19:00-06:00, OV_THREADS=4); R-29 OpenVINO;
R-30 dev split; R-31 dev SMB shares. gk's per-user Python stays 3.12.10.

Tools: `node tools/dev-hosts.mjs` sync/api/dash/test (23 suites)/pytest (58)/worker/on/push and
`release <vf|gk> --yes-production` (committed HEAD only). node --test on vf: 24. Production on vf:
D:\SafeWatchProd\deploy\server-pc\{prod-update,prod-migrate,prod-services,prod-url}.ps1. gk: E:\SafeWatch\prod\deploy\
prod-worker\gk-prod-worker.ps1 status|start|stop|schedule-install|schedule-remove.
Traps: PowerShell vars are case-insensitive ($m == $M); PS 5.1 strips inner double quotes for native exes (put scripts in
a file); suites use process.exitCode; never the python.org installer on gk; never `python -` in Git Bash; auto mode may
refuse production reads/deploys without a fresh yes in the session.

1. When the owner says vf-prod-access + the env copy are done: `release gk --yes-production` (gets the crop default),
   then on gk `gk-prod-worker.ps1 schedule-install` and `status` (window, schedule next run 19:00, checkout sha, RAM).
   G8: Camera health (production admin :4080) shows "AI worker off until 19:00" or, after 19:00, running. Closes G1.
2. The physical test (PHYSICAL-TEST §3-4): camera added + entrance region drawn on the PRODUCTION admin, Pi per
   raspi-camera-agent/RASPI_SETUP.md (owner), a schedule, consenting volunteers first (S5.5). Camera health: publishing,
   window in session. Next morning: replays, Unknowns named (R-12 backfills attendance).
3. Calibration on that footage only (S5.3 calibrate_*.py: SIMILARITY_THRESHOLD, MIN_FACE_PX (most found faces are
   under 50 px), PPE per-class, presence frames, motion). Record every number moved.
4. Later: steel-toe run 2 (S4.6; uploads = yeses), S2 Supabase/Aiven leftovers, S1.2 route matrix, named tunnel.

Fixture data only for anything committed (P1). Edit/Write tools for code. Parse-check every .ps1 and `bash -n` every .sh.
A green suite is not a screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a
code block.
```
