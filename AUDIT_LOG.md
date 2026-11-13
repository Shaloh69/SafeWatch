# SafeWatch — Audit Log

Running history of audit-mode sweeps (`SAFEWATCH_AUDIT_AND_MAINTENANCE.md` §1). Append a new
dated entry each time audit mode runs — this file is never overwritten, only added to.

---

## 2026-08-02 — First full audit (post Phase 1–3)

Run after the functionality fixes (`SAFEWATCH_FUNCTIONALITY_REVAMP.md`), the Raspberry Pi camera
agent + live view/recording pipeline (`SAFEWATCH_CAMERA_AGENT.md`), and the design/hosting revamp
(`SAFEWATCH_DESIGN_AND_HOSTING.md`) were all complete and verified. First time this audit has run,
so §1.1's "bugs of the same shape already found once" swept the *entire* route surface, not just
what Phase 1 touched.

### What was checked

- Every route in `server/APIserver/src/routes/` (9 files, 26 handlers) re-checked for: missing
  `requireAuth`, tautological/wrong-column JOIN conditions (the shape of the original
  `attendance.js` bug), unconditional inserts missing a duplicate-check, and unvalidated
  `req.params`/`req.body` fields reaching a query.
- Every JOIN in the codebase (`grep -i JOIN` across `server/APIserver/src`), read in full context,
  not just the JOIN line in isolation.
- `server/AIserver/app/main.py` and `db.py` for the same classes of problem, plus a check for
  literal N+1 patterns (a query inside a loop over a growing dataset — as opposed to a query inside
  a loop over a single frame's detected faces, which is bounded by face-count, not table size, and
  isn't the same problem).
- `.gitignore` coverage for `.env` files, and full git history (`git log --all --diff-filter=A`)
  for any secret/credential file ever having been committed.
- `express-validator` (a `package.json` dependency since before this audit) actually being used
  anywhere (it wasn't).
- Whether Supabase Storage or `media-server/` recordings had any stated/enforced retention policy
  (§1.1a).

### Found and fixed this pass

1. **Two hot-path queries had no composite index backing their actual WHERE clause.**
   `get_last_attendance_gap_seconds` (`student_id` + `schedule_id` on `attendance_logs`, the
   hottest read in the system — runs on every known-face detection) and
   `get_last_unsupervised_alert_gap_seconds` (`camera_id` + `student_id` on `unsupervised_alerts`,
   a table with no scoping mechanism bounding its growth). Added `idx_student_schedule` and
   `idx_camera_student`. Verified via `EXPLAIN` + `FORCE INDEX` against the local test DB — commit
   `0427002`. **Not yet applied to the production Aiven database** — see Flagged, below.
2. **Every route leaked raw DB error text to the client.** `catch (e) { res.status(500).json({
   error: e.message }) }` in all 26 handlers sent MySQL error internals (column/constraint names)
   straight to the browser. New `middleware/errorHandler.js`, registered last in `index.js`: logs
   the full error server-side, returns a generic message to the client. Deliberate domain-specific
   responses (404s, 409s, 400s) untouched. Verified against a running server — commit `8972a81`.
   Same fix applied to AIserver's three generic-500 paths in `main.py` — commit `a1bc244` (not
   independently live-tested; no trained model file in this dev environment to start AIserver with,
   a pre-existing limitation — verified via syntax check + diff review of a 3-occurrence string
   substitution with no control-flow change).
3. **No input validation anywhere, despite `express-validator` already being installed.** Every
   `:id`/`:schedule_id` URL param, and the body fields on `cameras`/`schedules`/`students`/
   `unknowns` POST/PATCH routes, now validated before reaching a query. Verified with 10 real
   invalid-input requests (each correctly rejected with 400) and re-ran the equivalent valid
   requests to confirm the happy path is unaffected — commit `f28e5a4`.
4. **Supabase Storage had no retention policy, and it grows unboundedly.** `media-server/`'s local
   recordings already had one from Phase 2 (`recordDeleteAfter: 30d`, enforced by MediaMTX itself).
   New `server/AIserver/scripts/cleanup_storage.py`: 90-day retention for reviewed (not pending)
   `unknown-clips`, 365-day retention for `attendance` thumbnails — both CLI-configurable, dry-run
   by default. Verified the DB-selection logic against the local test DB (forced 0-day windows to
   confirm it actually finds real rows, confirmed default windows correctly find zero on recent
   test data) and unit-tested the storage-path regex against the real filename shape
   `storage.py`'s upload functions produce. Never run with `--execute` — commit `3baa718`.

### Re-confirmed clean (no new instance of a known bug shape found)

- Every JOIN condition in the codebase — no tautological self-joins like the original
  `attendance.js` bug (`al.student_id = al.student_id`) anywhere else.
- Every data-bearing route has `requireAuth` with an appropriate role list; the two exceptions
  (`auth.js`'s login routes, `internal.js`'s shared-secret bridge) are correctly unauthenticated by
  design, not oversights.
- No secret/credential file has ever been committed to this repo's git history.
- `.gitignore` correctly excludes every real `.env` file across both servers and both dashboards.

### Flagged, not fixed this pass

- **Complete absence of automated tests.** `Documentation.md` and every file reviewed this session
  show zero checked-in, repeatable automated test coverage on the compliance/attendance logic —
  exactly the logic a school would want to trust most. This project has extensive *manual*
  verification from every phase (Playwright browser sessions, curl-driven API tests, `EXPLAIN`
  query analysis, real Docker/pm2 process tests) but none of it is a runnable suite checked into
  the repo. Per §1.1: flagging this explicitly rather than letting it become background noise.
  Reason not addressed this pass: building a real automated test suite (fixtures, a CI-friendly
  disposable-DB harness, coverage of the dedup/schedule/PPE-status logic specifically) is its own
  substantial project, not a same-pass audit fix.
- **Composite indexes (`idx_student_schedule`, `idx_camera_student`) not yet applied to the
  production Aiven database.** `schema.sql`'s `CREATE TABLE IF NOT EXISTS` only affects fresh
  installs. The exact `ALTER TABLE ... ADD INDEX ...` statements are in commit `0427002`'s message.
  Not applied here: no access to production credentials from this session, and altering a live
  production schema isn't something to do without the user's explicit sign-off regardless.
- **Login endpoints (`auth.js`) have no rate limiting.** `POST /api/auth/admin/login` and
  `/teacher/login` are brute-forceable — noticed while reviewing `auth.js` for this audit, not
  something the doc's checklist named explicitly, but worth recording rather than letting it go
  unrecorded now that it's been noticed. Not fixed this pass: outside this audit's stated checklist,
  and picking a rate-limit strategy (per-IP, per-account, lockout duration) is a small product
  decision worth its own pass rather than a rushed addition here.
- **Storage cleanup script not scheduled to run automatically.** Built and verified in dry-run mode
  only. Scheduling it (Windows Task Scheduler, per `DEPLOYMENT.md`'s pattern for other host-PC
  automation) is left to the user to enable deliberately — deleting storage objects isn't
  reversible, so this shouldn't start running unattended without a human having reviewed its output
  at least once first.

### Documentation drift identified

`Documentation.md` predates Phase 1–3 entirely — written before the real-time event bridge, the
four new pages, the camera agent, the live view/recording pipeline, and the whole design/hosting
revamp existed. Addressed as its own pass immediately following this audit entry, not folded in
here (SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.2 lists "an updated Documentation.md" as a distinct
audit output).

## 2026-11-13 — Track sign-off truth pass (S7.4)

The track that began on 2026-10-19 (`docs/track/SYSTEM-ANALYSIS.md`) replaced most of what the entries above
describe. Under R-14 the system now records class windows and processes them offline into walk-by replays. R-25 moved
everything onto the server PC's own MySQL and disk (no Aiven, no Supabase in production), and production runs as NSSM
services rather than pm2/Docker. The open items above, with their current state:
- **No automated tests:** closed. e2e 30 suites (route matrix 57 routes / 274 cases), node 30, pytest 60, plus a worker
  regression video. They run on the dev hosts, not in CI.
- **Composite indexes on production:** closed. Production was initialised from `schema.sql` on 2026-11-09, which has both.
- **Login rate limiting:** closed (S-5, 2026-11-09).
- **Storage cleanup schedule:** superseded. Supabase is not used in production. MediaMTX deletes recordings after 7 days
  (R-5); a term-end clip cleanup is not built.
- **Documentation drift:** closed. `Documentation.md` and `README.md` were rewritten against the production code
  (`9e03966`). `DEPLOYMENT.md` and `SETUP.md` moved to `docs/predated/` with banners, the cloudflare guides are bannered
  as partly stale, and `ecosystem.config.js` / `media-server/docker-compose.yml` are marked superseded.

Final registers, open items and every uncalibrated threshold: `docs/SIGNOFF.md`.
