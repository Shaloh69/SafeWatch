# tests/e2e: end-to-end suite (S1.0)

Throwaway session scripts promoted so they stop getting lost with the session scratchpad.
They run against the **live local stack with fixture data only** (P1), never mocked JSON (§2c).

| Script | Covers | Proof it prints |
|---|---|---|
| `events-api.mjs` | S3.0 events API: auth, S-3 scoping, signed clip token misuse, Range, summary, R-15 relabel | `ALL PASS` / exit code |
| `unknown-clip-ui.mjs` | S6.3b: Database/Unknowns sheet plays the walk-by clip (both apps, 390 phone), deep link to Replays and back (`?open=`), 2 walk-bys (temp row, removed), manual mark (no clip), events API down | `ALL PASS (19)` / exit code; screenshots still need reading |
| `auth-ratelimit.mjs` | S-5: failed-login throttle (both login routes), successes never counted, Retry-After, login page locked message (1440 + 390, both themes; `NO_UI=1` skips) | `ALL PASS (9)` / exit code |
| `access-requests-api.mjs` | S6.4 Request access API: public departments, validation, no-enumeration 202s, honeypot, per-IP 5/h limit (random 127.x source IPs), admin queue auth, approve → account from the chosen password, reject, 409/404, email-already-instructor race | `ALL PASS (24)` / exit code |
| `request-access-ui.mjs` | S6.4 Request access in the browser: login link, page (1440 + 390, both themes), submit → DB, 400, offline, admin approve/reject in Alerts, new instructor logs in, real 429 (restart the API to reset the limiter before re-running within the hour) | `ALL PASS (18)` / exit code; screenshots need reading |
| `student-profile-ui.mjs` | S6.4 Student profile: list → sheet → page, clip switch, back to sheet, class row → Database sheet, teacher 1440/390 both themes, S-3 scoped student, empty, 404, API down (no false all-clear) | `ALL PASS (13)` / exit code; screenshots need reading |
| `replays-ui.mjs` | Replays page (both apps): screenshots 1440 both themes + teacher 390, playback, toggles, live relabel, API-down | per-view probes; screenshots still need reading |

Setup: `cd tests/e2e && npm ci` (pinned playwright 1.56.1), Chrome installed (Playwright's Chromium has no H.264).
Stack: `docker start safewatch-dev-mysql`; reseed; APIserver; dashboards (see docs/track/CONTINUE-*.md for ports).
Synthetic clips: `server/AIserver/.venv-test/Scripts/python.exe server/AIserver/scripts/make_fixture_clips.py`.
**Run everything:** `cd tests/e2e && npm ci && npm run test:own-api` (stop your own APIserver first; the
runner starts it, restarts it before suites that use up the per-IP limiter, and stops it). With your own
API already running: `npm test`. Options: `--only a,b`, `--no-ui`. It refuses any DB but 127.0.0.1:33062,
reseeds before every suite and on teardown, and exits non-zero on any failure. `replays-ui` is
probe-only (no assertions): the runner reports it as RAN, and its screenshots must be read.
Still to come (S1.1–S1.3): pytest for AIserver, a disposable-DB route matrix, socket auth tests.
