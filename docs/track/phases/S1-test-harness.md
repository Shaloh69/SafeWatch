# S1 — Test Harness

**Goal:** make "it works" repeatable. There are zero tests today. This phase writes tests and the
harness. It doesn't fix defects, but the S2/S3 regression tests are written here, **failing**.

## S1.1 — AIserver pure-logic tests (pytest, no model, no DB)
- [ ] `server/AIserver/tests/`, `pytest` added to a `requirements-dev.txt`
- [ ] `reliability.aggregate_ppe_status`: under min frames → UNKNOWN; at min frames → NON_COMPLIANT;
      a single flicker → COMPLIANT; empty input
- [ ] `PPEDetector` compliance logic with a stub model: a violation wins, an undetermined category
      → UNKNOWN, all categories proper → COMPLIANT
- [ ] `TrackletManager`: finalizes when a track ends, keeps the best-quality frame, aggregates PPE
- [ ] `PersonPresenceTracker`: confirms exactly once at PRESENCE_MIN_FRAMES
- [ ] `find_matching_pending_unknown`, and the `FaceRecognizer` threshold bands (identify vs
      possible match)
- [ ] D-3 and D-4 regression tests written now and **seen failing**: "a seated track is logged
      within N seconds", "a tracklet holds at most K frames"

## S1.0 — End-to-end suite on the live dev stack (added 2026-11-09, S6 session 3)
- [x] `tests/e2e/run-all.mjs` (`npm test` / `npm run test:own-api` in `tests/e2e`): refuses any DB but
      the local dev one, checks the stack, reseeds before every suite and on teardown, runs 7 suites
      (events API, access-requests API, S-5 throttle, Unknown clip, student profile, request access,
      replays probes), exits non-zero on any failure, labels probe-only suites "RAN" rather than PASS.
      First full run 2026-11-09 with `--own-api`: 6 asserting suites PASS, replays-ui RAN. This is
      NOT S1.2: no disposable DB, no `supertest` route-level matrix for every route yet.

## S1.2 — APIserver integration tests (disposable Docker MySQL)
**Ruled 2026-11-12 (R-26, inform after):** the "disposable Docker MySQL" predates R-30 (nothing runs on the laptop). The
matrix runs as an e2e suite against the dev API on vf; `run-all` reseeds `safewatch_dev` before and after every suite
(3 teachers, today's + 13 days of schedules, 12 students), which is the per-run reset. Plain `fetch`, no `supertest`:
the live process is the thing under test (CLAUDE.md verification table).
- [x] Test runner (`node:test` + `supertest`, or Jest) with an `npm test` script
      **Done 2026-11-12:** `server/APIserver` `npm test` = `node --test` (unit, **30**: incl. the new MediaMTX guard);
      `tests/e2e` `npm test` = run-all
- [x] A fixture DB built from `schema.sql` plus a seed (2 teachers, 2 schedules, students), created
      and destroyed per run
      (as ruled above: reseeded per suite, never a shared state between suites)
- [x] **Authorisation matrix** for every route: 401 without a token, 403 for the wrong role, **403
      for the wrong teacher** (S-3, seen failing), 400 on malformed input, then the happy path
      **Done 2026-11-12:** `tests/e2e/route-matrix-api.mjs`, in run-all (fresh API). Route list read from the routers:
      a missing or stale entry fails (**seen failing** with `MATRIX_DROP`), and a teacher route with an id needs an
      owner-403 case or a written scope reason. 55 routes, **263/263 on vf** (the machine-key cases SKIP on gk, where
      the dev key never goes, and say so). Its first run found 3 defects, all seen failing then fixed: login with a
      malformed body → 500 (now 400, validators after the limiter), enroll-face with the AI server down → 500 (now 503),
      and (writing it) S-12
- [x] S-4 regression test: an unknown-enroll cannot overwrite another student's name without the
      ruled-on permission (seen failing)
      (2026-11-11, `teacher-scope-api.mjs`: 19 FAIL before the fix)
- [ ] D-1 regression test: the CSV export works through the dashboard's real call path (seen failing)

## S1.3 — Socket and bridge tests
- [x] A `socket.io-client` test: an unauthenticated connect is **rejected** (S-1, seen failing)
      **Done 2026-11-11**: `tests/e2e/socket-auth.mjs` (seen failing on both refused-connect checks), in run-all
- [ ] `/api/internal/events`: rejects a wrong key, rejects an unknown event, emits with the
      student name added
      (part, 2026-11-12: the route matrix covers wrong/no key 401, retired event 400, accepted event 200; the socket
      payload with the student name is still unchecked)

## S1.4 — One command
- [ ] `scripts/test-all.sh` (or a root `package.json` script) runs pytest + the API suite + the
      socket test, and **exits non-zero if any fail**
- [ ] Record its first run in PROGRESS: what passes and what fails as expected
