# Continue: next session (written 2026-11-10 at the end of S6 session 5)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 session 5 table, registers) ·
docs/track/TRACK-RULES.md §2b, §2c, §3 · docs/track/phases/S4-*.md and S3-*.md (next work) ·
deploy/server-pc/README.md (only if touching the server). Open with the status line.

## State (2026-11-10)
- **S6.4 is done**: Analytics (both apps, `GET /api/analytics`) and Camera health (admin, `GET /api/cameras/health`)
  PASS, screenshots read. S6 open items: S6.1 hex-literal sweep, S6.3b backlog estimate (needs the worker), D-29.
- Fixtures now span 14 days (`seed-fixtures.js`: weekday pattern, seeded PRNG, synthetic only) plus one silent class on
  the offline CAM 2. Today's fixture classes are clamped to the current day (seeding near midnight used to wrap them).
- e2e: `tests/e2e/run-all.mjs` has 11 suites (new: analytics-api, analytics-ui, camera-health-api, camera-health-ui).
  The full run against the server takes ~12 min; run with `run_in_background` or `--only`.
- **User rule (2026-11-09): "dont run production yet; when developing run what's needed for that part."** Server dev
  stack STOPPED at session end; production NSSM services Stopped + Manual (never started this session).
- Server dev checkout `D:\SafeWatch` is at `9358998` (or the docs commit after it), both dashboards rebuilt there.
- Laptop gotcha: another project's server holds `127.0.0.1:3001` on the laptop. For local iteration run SafeWatch's API
  on `PORT=3011` against the server dev DB (`node --env-file=<db env from tests/e2e/.env.server> src/index.js`) and
  `next dev -p 3100/3102` with `NEXT_PUBLIC_API_URL=http://localhost:3011`; Docker Desktop is usually off.

## 1. Then, in order
1. **D-29** (small, both apps): the dashboard "Walk-bys today" stack puts status green on status red (deutan ΔE 2.3 in
   light). Use the Analytics emphasis form (lacking PPE red vs neutral ink, validated) + icon legend; re-shoot dashboard.
2. **S4.2 taxonomy**: `ppe_detector.py` → the 9 trained classes (CLASSES.md), `keybinds.json`; copy `best.pt` from
   `C:\SafeWatchData\kaggle\run1\output` (not committed).
3. **S3.0 worker**: offline single-worker job over finished segments → `events` (idempotent `event_key`), R-10 lead
   window (30 min default), `processing_jobs` → then Camera health's backlog tile and the Replays backlog estimate
   become real (both currently say "not tracked" honestly).
4. **S2 R-25 media**: AIserver `storage.py` → `D:\SafeWatchData\media` + signed URLs (R-4); drop Supabase/Aiven
   leftovers. Then S1.1–S1.3.
5. Ask when relevant (each its own yes): AIserver on the server, a named tunnel on an owned domain, Pi relay →
   `100.73.32.85:8554`, R-3 (repo still public), starting production.

## E2E against the server dev stack (unchanged)
```
ssh -o BatchMode=yes -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85     # background
powershell ... dev-stack.ps1 start [api,admin,teacher]                 # on the server, only what the suite needs
cd tests/e2e && node --env-file=.env.server run-all.mjs [--only a,b | --no-ui]
```
