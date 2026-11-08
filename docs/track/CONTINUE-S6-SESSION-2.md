# Continue: S6 session 2 (written 2026-11-09, updated through the session)

Read: CLAUDE.md · docs/PROGRESS.md (status line, S6 G2 table, register 3) · docs/track/TRACK-RULES.md
(§2b, **§2c new**: Figma = scheme, bland pages rebuilt from online template layouts; every page
tested against the real APIserver) · DESIGN.md (rewritten from Figma) · docs/track/phases/S6-design-and-pages.md.
Open with the status line.

## Stack (local, fixture data only, P1)
- MySQL: `docker start safewatch-dev-mysql` (:33062). Schema + R-22 migration applied.
  Reseed: `cd server/APIserver && node scripts/seed-dev-data.js && node scripts/seed-fixtures.js`
  (the fixture seed refuses a non-local DB_HOST; times are relative to "now", so reseed each session).
- APIserver: `node src/index.js` (:3001).
- Dashboards on **:3100 (admin)** and **:3102 (teacher)**: `npx next dev -p 3100` / `-p 3102`.
  :3000/:3002 are taken by ArchieShoppe's dev servers. Check `<title>` says SafeWatch before shooting.
- Playwright: scratchpad `npm i playwright@1.56.1`, launch with
  `executablePath: %LOCALAPPDATA%/ms-playwright/chromium-1248/chrome-win64/chrome.exe`.
  Hide the Next dev badge: `nextjs-portal{display:none!important}`.

## Rules added mid-session (user, 2026-11-09): TRACK-RULES §2c
ALL Figma layouts count as bland: re-lay out every page from real online templates (shadcn blocks,
Untitled UI, SOC dashboards…) with new components; Figma keeps only colours, brand, fonts and content.
Every page is tested against the real APIserver: every state (populated/empty/error via a blocked
route/live socket) and every action through the UI, checked in MySQL.

## Reusable scripts (scratchpad; recreate if gone)
`shoot-page.mjs <out> <screen> <adminPath|-> <teacherPath|-> [--offline] [--full]` (run with
`MSYS_NO_PATHCONV=1`: Git Bash rewrites "/path" args) · `db-flows.mjs` (Database UI flows + SQL checks) ·
`matrix.mjs` (R-20/S-3 API matrix) · `live.mjs` (socket live-update check).

## Done in session 1
Rulings R-18..R-22 (all as recommended) · BEFORE shots (`design/before/`, d5bdc76) · Figma frames rendered
to `design/figma/` (gitignored) · Figma tokens in both apps + DESIGN.md · **login PASS** (split layout,
c0ea144) · **R-22 backend** (subjects/EDP/departments, 2d2e202) · template shell + **dashboards PASS** (f0b8dd4) ·
**R-20 approvals backend** + S-10 / D-24 fixes + S-3 list scoping (abffd15) · **Database + Unknowns PASS**
(2833c20, D-1 fixed). Screens 7/15.

## Next, in order (user's order)
schedules (grouped by department) →
instructors → alerts (new page) → settings (add-subject + R-20 approvals) → camera/replays (R-18) →
teacher pages → missing pages (sign-up/request access: see open question below).

## Open for the user
- Aiven: apply BOTH migrations in `server/database/migrations/` (r22, r20)? (P2, needs a yes)
- The user said the "Sign Up page" is bland, but R-19 = admin-provisioned. Confirm: build "Request access"
  (an admin-approved sign-up, which reuses the R-20 approval queue), or no sign-up at all?
- Kaggle run 1 (`shemjoshuadumpor/safewatch-ppe-train-v1`) was RUNNING at the last check.
