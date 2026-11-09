# Continue: next session (written 2026-11-10 at the end of S6 session 6)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 session 6 table, registers) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (the S3.0 worker) ·
docs/track/SYSTEM-ANALYSIS.md §1a, §4a, §4b (record → offline → replays; walk-past; class windows) ·
deploy/server-pc/README.md only if touching the server. Open with the status line.

## State (2026-11-10)
- **Done this session:** D-29 (dashboard walk-bys chart in the emphasis form) + D-30 (dashboard hydration mismatch
  dropped the light theme) PASS, screenshots read; `tests/e2e/dashboard-ui.mjs` (41 checks) is suite 12 in run-all.
  **S4.2 done:** `server/AIserver/app/models/ppe_taxonomy.json` is the one class list (9 classes = run-1 model ids),
  AIserver refuses a model on another taxonomy at startup, label tool uses model ids (D-31), `node scripts/check_taxonomy.mjs`.
- `best.pt` (Kaggle run 1) is at `server/AIserver/models/ppe.pt` **on the laptop only** (gitignored). Local AIserver:
  `cd server/AIserver && DB_HOST= MODEL_PATH=./models/ppe.pt .venv-test/Scripts/python.exe -m uvicorn app.main:app --port 8011`
  (`DB_HOST=` skips the embeddings refresh; `/api/*` needs `x-internal-key` from `.env`). Stop it after.
- Open from D-29: the dashboard "Violations" tile counts identified students only, while the chart counts an Unknown
  seen lacking PPE (decide with D-7); the other UI suites should also listen for `pageerror` (D-30 showed only there).
- Server dev stack STOPPED; production NSSM services Stopped + Manual (never started). Laptop: two SafeWatch `next dev`
  servers (:3100/:3102) from an earlier session were still running at the end; the user was asked whether to stop them.
- Repo still public (R-3); nothing pushed (this session added 6 commits after `6da5bb0`, on top of earlier unpushed ones; G11).

## 1. Then, in order
1. **S3.0 worker** (new phase S3): offline single-worker job over finished MediaMTX segments → `events` (idempotent
   `event_key`), R-10 lead window (30 min default, `DETECTION_LEAD_MINUTES`), R-11 back-to-back clipping,
   `processing_jobs` table (migration on `safewatch_dev` only) → then Camera health's backlog tile and the Replays backlog
   estimate become real. Judge it against a student WALKING PAST (1–3 frames). PPE per person, not per frame (D-16),
   is where the S3 phase file starts; check it before designing.
2. **S2 R-25 media**: AIserver `storage.py` → `D:\SafeWatchData\media` + signed URLs (R-4); drop Supabase/Aiven leftovers.
   Then S1.1–S1.3.
3. Ask when relevant (each its own yes): AIserver on the server (RAM ~0.7 GB free), a named tunnel on an owned domain,
   Pi relay → `100.73.32.85:8554`, R-3, starting production, pushing.

## E2E against the server dev stack (unchanged)
```
ssh -o BatchMode=yes -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85     # background (may already be open)
ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatchData\run\dev-stack.ps1 start api,admin,teacher"
cd tests/e2e && node --env-file=.env.server run-all.mjs [--only a,b | --no-ui]
```
Rebuild dashboards there after UI changes: bundle → scp → `git -C D:\SafeWatch pull --ff-only <bundle> main`, then
`D:\SafeWatchData\run\rebuild.ps1 admin,teacher` (stops, builds, restarts one at a time). Remote shell is PowerShell
5.1: `;` not `&&`. Check `tsc` exit codes one by one, never through `(…; echo) &&`.
