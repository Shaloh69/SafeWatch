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
- [ ] Test runner (`node:test` + `supertest`, or Jest) with an `npm test` script
- [ ] A fixture DB built from `schema.sql` plus a seed (2 teachers, 2 schedules, students), created
      and destroyed per run
- [ ] **Authorisation matrix** for every route: 401 without a token, 403 for the wrong role, **403
      for the wrong teacher** (S-3, seen failing), 400 on malformed input, then the happy path
- [ ] S-4 regression test: an unknown-enroll cannot overwrite another student's name without the
      ruled-on permission (seen failing)
- [ ] D-1 regression test: the CSV export works through the dashboard's real call path (seen failing)

## S1.3 — Socket and bridge tests
- [x] A `socket.io-client` test: an unauthenticated connect is **rejected** (S-1, seen failing)
      **Done 2026-11-11**: `tests/e2e/socket-auth.mjs` (seen failing on both refused-connect checks), in run-all
- [ ] `/api/internal/events`: rejects a wrong key, rejects an unknown event, emits with the
      student name added

## S1.4 — One command
- [ ] `scripts/test-all.sh` (or a root `package.json` script) runs pytest + the API suite + the
      socket test, and **exits non-zero if any fail**
- [ ] Record its first run in PROGRESS: what passes and what fails as expected
