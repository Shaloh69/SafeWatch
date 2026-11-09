# Continue: next session (written 2026-11-09 at the end of S6 session 2)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 + S3.0 G2 tables, registers) ·
docs/track/TRACK-RULES.md §2b, §2c, §3 · DESIGN.md · docs/track/phases/S6-design-and-pages.md.
Open with the status line.

## 0. Check with the user first (one AskUserQuestion round)
- **Aiven (P2):** the user said YES to the r22 + r20 migrations on 2026-11-09, but there are no Aiven
  credentials on this machine. If `server/APIserver/.env.aiven` (DB_HOST/PORT/USER/PASSWORD/NAME) and
  `server/APIserver/certs/ca.pem` now exist (both gitignored): dump the schema first
  (`mysqldump --no-data`), apply `migrations/2026-11-09_r22_*` then `_r20_*`, and verify with SHOW CREATE TABLE.
  The S3.0 `2026-11-09_s30_events.sql` is a separate yes. Never print the password.
- The stale session-1 APIserver on :3001 (PID 31348): may Claude stop it? (Auto mode refused.)
- R-3: has the repo been made private? Check with an anonymous `git ls-remote`.

## 1. Then, in order
1. **S6.3b leftovers:** the Unknowns page links each Unknown to its replay clip(s) (event by
   `unknown_detection_id`), both apps. Backlog estimate waits for the worker.
2. **S6.4 new pages**, each laid out from a real online template first (§2c), real API, register row
   first: Analytics, Camera health, Student profile, and **Request access** (R-19 amended: name, email,
   department → R-20 admin queue; the account is created only on approve; needs a new request type
   and an unauthenticated rate-limited POST, see S-5).
3. **S1:** turn `tests/e2e/` (events-api, replays-ui) plus the other flows (db-flows, matrix, sched,
   teach, alert, settings, stud, cam, live socket) into a checked-in suite with setup/teardown.
4. S4.2 taxonomy (9 trained classes in `ppe_detector.py`) → copy `best.pt` → **S3.0 worker**
   (processing_jobs, segment watcher, motion pre-pass, events + clips writing the v1 box JSON contract
   in `server/AIserver/scripts/make_fixture_clips.py`), R-10 lead window in `recordingScheduler.js`.

## Stack (local, fixture data only, P1)
- `docker start safewatch-dev-mysql` (:33062); reseed every session:
  `cd server/APIserver && node scripts/seed-dev-data.js && node scripts/seed-fixtures.js`
  (needs the events table: `migrations/2026-11-09_s30_events.sql` is applied to the dev DB).
- Synthetic clips (once per machine): `server/AIserver/.venv-test/Scripts/python.exe
  server/AIserver/scripts/make_fixture_clips.py` → `server/data/clips/fixtures/` (gitignored).
- If :3001 is free: APIserver `node src/index.js`, dashboards `npx next dev -p 3100|3102`. If the stale
  :3001 is still there: `PORT=3011 node src/index.js` and `NEXT_PUBLIC_API_URL=http://localhost:3011 npx next
  dev -p 3110|3112`. **Restart the dashboards after every frontend edit**: HMR falls back to
  `.env.local` (:3001) for recompiled modules. :3000/:3002 belong to ArchieShoppe; never stop them.
- Stop only your own dev servers: `taskkill /PID <npx pid> /T /F` (TaskStop leaves the Next children).
- Playwright: `npm i playwright@1.56.1` in the scratchpad, `chromium.launch({ channel: 'chrome' })`
  (bundled Chromium has no H.264). Run `tests/e2e/*.mjs` with API/ADMIN/TEACHER env vars.

## Done in S6 session 2 (commits 85c498c … this wrap-up)
Kaggle run 1 (mAP50 0.903) · rulings R-1..R-15 decided · retention 7 d raw / clips for the term ·
`.env.*`/certs/pem gitignored · S3.0 events table + API + signed clips + synthetic fixtures ·
Replays clip player + canvas overlay PASS in both apps (screens 15/15) · tests/e2e seed.
