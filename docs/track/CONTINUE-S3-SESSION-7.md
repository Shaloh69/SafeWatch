# Continue: S3 session 7 (written 2026-11-11 at the end of S3 session 6)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 6 table, G1, OPEN RULINGS) ·
deploy/PHYSICAL-TEST.md (the ordered production steps, every YES marked) · docs/track/TRACK-RULES.md ·
deploy/prod-worker/README.md · deploy/dev-hosts/README.md. Open with the status line.

State: development for the first full physical test is DONE (S-1 socket auth, worker night window, Pi relay-only
install, prod scripts, S3.8 9/9). What is left are the owner's yeses, then the test itself.
G1 is OVER its limit (2): (a) the production scripts are parse-checked only (they run only with yeses; auto mode also
refused a read-only smoke test); (b) D-18 FACE_CROP=persons is unit-proven but default OFF and unmeasured on real faces
(auto mode refused copying 0084 to gk as PII handling). Build NOTHING new until one closes.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production, push, Pi, vf shares/firewall/keys, tunnel, prod migrations, Kaggle, real
footage on a shared PC): each its own explicit yes, asked with what changes and how to undo it.
Rulings: R-27 coverall wearers wear steel-toe; R-28 PRODUCTION worker = gk, nights (WORKER_WINDOW 19:00-06:00,
OV_THREADS=4, 0.87 s/frame); R-29 OpenVINO; R-30 dev split (vf = dev DB + API, gk = dashboards + e2e + worker venv,
kiosk = dev worker + pytest); R-31 SMB shares (dev, done). gk's per-user Python stays 3.12.10 (owner: as recommended).

Tools: `node tools/dev-hosts.mjs` sync/api/dash/test (23 suites)/pytest (58)/worker/on/push, and NEW
`release <vf|gk> --yes-production` (committed HEAD only, sha-checked). node --test on vf: 24. Dev migration rehearsal:
`on vf -- '& .\deploy\server-pc\prod-migrate.ps1 -Dev'`. Relay test: `on kiosk -- '& .\deploy\dev-hosts\kiosk-relay-test.ps1'`.
Traps: PowerShell vars are case-insensitive ($m == $M); PS 5.1 strips inner double quotes for native exes (put scripts in
a file); suites use process.exitCode; never the python.org installer on gk; never `python -` in Git Bash.

1. With the owner, step through deploy/PHYSICAL-TEST.md §1-2, one yes per step: release vf, prod-update, prod-migrate dry
   run then -Apply (s30b, s37, s38, s39: FOUR, not three), prod-services start + prod-url, vf-prod-access.ps1 (owner,
   elevated) + env copy, release gk, gk schedule-install. After each: name the observation, look (Camera health, the
   prod API /health, gk-prod-worker.ps1 status). Closes G1 (a).
2. D-18 measurement: ask where real footage may be processed (gk E:\SafeWatch\data, or the owner runs eval_video
   themselves): eval_video on 0084 with FACE_CROP=off vs persons, faces found + gated per walker. Closes G1 (b); then
   decide the default.
3. The physical test (§3-4): camera + Pi (RASPI_SETUP.md), entrance region, a schedule, consenting volunteers first
   (S5.5). Next morning: replays, Unknowns named, attendance backfilled (R-12).
4. Then calibration on that footage only (S5.3: calibrate_*.py), steel-toe run 2 (S4.6, uploads = yeses), S2 Supabase /
   Aiven leftovers, S1.2 route matrix.

Fixture data only for anything committed (P1). Edit/Write tools for code. Parse-check every .ps1 and `bash -n` every .sh.
A green suite is not a screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a
code block.
```
