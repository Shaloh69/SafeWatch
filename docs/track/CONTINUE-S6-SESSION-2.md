# Continue: next session (written 2026-11-09 at the end of S6 session 1)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 G2 table, registers) ·
docs/track/TRACK-RULES.md §2b, **§2c** (all Figma layouts are bland: re-lay out from real online
templates; Figma keeps only colours, brand, fonts and content; test every page against the real
APIserver) and §3 · DESIGN.md · docs/track/phases/S6-design-and-pages.md. Open with the status line.

## 1. Kaggle run 1 first (it was still RUNNING at session end)
    cd C:/SafeWatchData/kaggle
    C:/SafeWatchData/kvenv/Scripts/kaggle.exe kernels status shemjoshuadumpor/safewatch-ppe-train-v1
COMPLETE → `kaggle kernels output shemjoshuadumpor/safewatch-ppe-train-v1 -p run1` (relative -p; the CLI
mangles C:/ paths), paste metrics.json per-class P/R/mAP50 into PROGRESS, tick S4. ERROR → read run1's
log, fix scripts/kaggle/train_ppe.ipynb, copy into kernel_v1/, push again (ask first: G11). Don't copy
best.pt into AIserver yet (S4.2 first).

## 2. Ask the user (one AskUserQuestion round, with recommendations)
- Apply both dev-DB migrations to **Aiven**? (`server/database/migrations/2026-11-09_r22_*.sql`,
  `2026-11-09_r20_*.sql`; P2: say what changes and the undo at the bottom of each file)
- Sign-up: the user called the sign-up page bland, but R-19 = admin-provisioned. Build "Request
  access" (an admin-approved sign-up reusing the R-20 queue), or no sign-up at all?
- Still-open rulings R-1..R-8, R-10..R-13, R-15 (PROGRESS table).

## 3. Then, in order
1. **S3.0 events API** (offline worker output: one event per walk-by, clip URL, per-frame box JSON),
   then finish **S6.3b**: the clip player with a canvas overlay in `ReplaysView.tsx` (both apps, twin).
   Replays rows go FAILED → PASS only then.
2. **S6.4** remaining new pages (Analytics, Camera health, Student profile page), template-first (§2c).
3. **S1**: turn the scratchpad Playwright scripts (below) into a checked-in test suite.
4. S0.1/S0.2 leftovers, then S2 (S-1 socket auth, S-3 rest: GET /schedules/:id, enroll ownership).

## Stack (local, fixture data only, P1)
- `docker start safewatch-dev-mysql` (:33062); reseed every session (times are relative to now):
  `cd server/APIserver && node scripts/seed-dev-data.js && node scripts/seed-fixtures.js`
- APIserver `node src/index.js` (:3001) · AIserver (only for enrollment) `.venv-test/Scripts/python.exe -m
  uvicorn app.main:app --port 8000` (its log says "(Aiven)" but it uses DB_HOST=127.0.0.1)
- Dashboards: **:3100 admin / :3102 teacher** (`npx next dev -p 3100|3102`). :3000/:3002 belong to
  ArchieShoppe; never stop those processes. To restart the APIserver, stop only the PID on :3001
  whose parent command line contains `SafeWatch/server/APIserver`.
- Playwright: scratchpad `npm i playwright@1.56.1`, launch with
  `executablePath: %LOCALAPPDATA%/ms-playwright/chromium-1248/chrome-win64/chrome.exe`; hide the dev
  badge with `nextjs-portal{display:none!important}`; run scripts with `MSYS_NO_PATHCONV=1`.

## Scripts worth recreating as tests (they lived in the session scratchpad)
`shoot-page.mjs <out> <screen> <adminPath|-> <teacherPath|-> [--offline] [--full]` (1440 both themes +
teacher 390, blocked-API error state) · `db-flows` (Database: identify/instructor/delete/request/mark
present/CSV) · `matrix` (R-20/S-3 API: 24 cases) · `sched-flows`, `teach-flows`, `alert-flows`,
`settings-flows`, `stud-flows`, `cam-flows` · `live` (socket attendance:marked → KPI moves, no reload).

## Done in S6 session 1 (commits d5bdc76 … 4dfbba4)
BEFORE shots · Figma tokens + DESIGN.md · login · template shell · dashboards · Database + Unknowns ·
Schedules · Instructors · Alerts (new) · Settings (new) · Students · Cameras: all PASS · Replays built,
FAILED (blocked on S3.0) · backend R-22 + R-20 + instructor outcome · fixed S-10, S-11, S-3 (part),
D-1, D-24, D-25, D-26.
