# Continue: next session (written 2026-11-09 at the end of S6 session 3)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 tables, registers) ·
docs/track/TRACK-RULES.md §2b, §2c, §3 · DESIGN.md · docs/track/phases/S6-design-and-pages.md.
Open with the status line.

## 0a. Server PC (decided 2026-11-09; do this first). STATE: SSH works as `unkno`; MySQL 8.4 service
## `MySQL84` is up (127.0.0.1 only) with EMPTY DBs `safewatch` (sw_prod) + `safewatch_dev` (sw_dev);
## secrets in D:\SafeWatchData\secrets\mysql.env. No Docker/pm2/ffmpeg. See PROGRESS NEXT STEP item 0.
- `desktop-vf3d79q`, Tailscale 100.73.32.85, Windows 10 22H2, OpenSSH on 22. The user wants the dev servers
  to run THERE, not on the laptop, and both a dev stack and production set up.
- Test: `ssh -o BatchMode=yes <admin-user>@100.73.32.85 hostname`. If refused, the user still has to add the
  laptop key to `C:\ProgramData\ssh\administrators_authorized_keys` (admin account) and tell you the username.
- Read-only inventory first (OS, disk, Node, Git, Docker, MySQL service, existing SafeWatch folder, pm2,
  cloudflared, what listens on which port). Report, then plan.
- Code: `git bundle create safewatch.bundle --all` → `scp` → `git clone` there. No push (repo public).
  `.env` files are copied deliberately, never committed; the dev stack gets its own Docker MySQL with
  fixture data only. The production MySQL is never touched without a yes for that exact step.
- Then run the dashboards/API on the server PC and point laptop Playwright at
  `http://100.73.32.85:<port>` (dashboards need `NEXT_PUBLIC_API_URL` set to the server's address).

## 0. Check with the user first (one AskUserQuestion round)
- **Production migrations (P2, R-25: there is NO Aiven; production MySQL runs on the server PC).** Four
  migrations exist only on the dev DB: `2026-11-09_r22_*`, `_r20_*`, `_s30_events`, `_s64_access_requests`.
  Ask for a yes per file. If yes: get the server-PC connection details from the user (never print the
  password), `mysqldump --no-data` first, apply in that order, verify with SHOW CREATE TABLE.
- **R-25 follow-up:** AIserver still uploads crops to Supabase (`app/storage.py`, `cleanup_storage.py`) and
  `db.js`/`db.py` carry Aiven SSL. Recommend: media on the server PC's private disk, served via signed URLs
  like the event clips (R-4). Ask before changing.
- R-3: is the repo private yet? Anonymous `git ls-remote https://github.com/Shaloh69/SafeWatch.git`.
- Before starting servers, check for leftover SafeWatch dev processes (Get-CimInstance Win32_Process,
  node.exe with SafeWatch paths) and ask before stopping any you did not start this session.

## 1. Then, in order
1. **S6.4 Analytics** (admin + teacher): register row first, layout from a real dashboard template (§2c),
   real API (new aggregate endpoints, S-3 scoped), dataviz rules (load the `dataviz` skill: one axis,
   categorical palette validated with its script, status colours only with icon + word, hover layer,
   table view). Content: attendance rate by class, PPE violations by item over time, walk-bys per day.
2. **S6.4 Camera health** (admin): per camera status, last segment recorded/processed, backlog (needs
   `processing_jobs` from the worker, so show what exists honestly until then).
3. S4.2 taxonomy (9 trained classes in `ppe_detector.py`) → copy `best.pt` → **S3.0 worker**
   (processing_jobs, segment watcher, motion pre-pass, events + clips in the v1 box-JSON contract of
   `server/AIserver/scripts/make_fixture_clips.py`), R-10 lead window in `recordingScheduler.js`.
4. S1.1–S1.3: pytest for AIserver pure functions, disposable-DB route matrix, socket auth (S-1).

## Stack (local, fixture data only, P1)
- `docker start safewatch-dev-mysql` (:33062). Reseed: `cd server/APIserver && node scripts/seed-dev-data.js
  && node scripts/seed-fixtures.js`. Dev DB has r22, r20, s30, s64 applied.
- APIserver `node src/index.js` (:3001); dashboards `npx next dev -p 3100` (admin) / `-p 3102` (teacher);
  `.env.local` already points at :3001, so HMR is safe. :3000/:3002/:3003 are ArchieShoppe: never stop them.
  Probe ports with `curl` (Git Bash `netstat` and Get-NetTCPConnection were unreliable here).
- Tests: `cd tests/e2e && npm ci && npm run test:own-api` (stop your API first) or `npm test`. The
  request-access suite spends the in-memory per-IP limiter budget: `--own-api` restarts the API for it.
- Playwright runs real Chrome (`channel: 'chrome'`, H.264). A green suite is not a screen PASS: read the
  screenshots in `design/screenshots/e2e/<suite>/`.
- Patch files with the Edit tool; Python heredoc patches kept breaking on `\d` / `\n` escaping.

## Done in S6 session 3 (commits e56893d … this wrap-up)
R-25 recorded · S6.3b Unknowns → walk-by clip (both apps) · D-27 Unknown PPE shown · S-5 login throttle ·
Request access (API + page + admin approval) · Student profile page · S1.0 e2e runner.
