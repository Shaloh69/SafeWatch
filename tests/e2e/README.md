# tests/e2e: seed of the S1 harness (not a harness yet)

Throwaway session scripts promoted so they stop getting lost with the session scratchpad.
They run against the **live local stack with fixture data only** (P1), never mocked JSON (§2c).

| Script | Covers | Proof it prints |
|---|---|---|
| `events-api.mjs` | S3.0 events API: auth, S-3 scoping, signed clip token misuse, Range, summary, R-15 relabel | `ALL PASS` / exit code |
| `replays-ui.mjs` | Replays page (both apps): screenshots 1440 both themes + teacher 390, playback, toggles, live relabel, API-down | per-view probes; screenshots still need reading |

Setup: `npm i playwright@1.56.1` (any folder on NODE_PATH), Chrome installed (Playwright's Chromium has no H.264).
Stack: `docker start safewatch-dev-mysql`; reseed; APIserver; dashboards (see docs/track/CONTINUE-*.md for ports).
Synthetic clips: `server/AIserver/.venv-test/Scripts/python.exe server/AIserver/scripts/make_fixture_clips.py`.
S1 turns these into a real suite (runner, fixtures setup/teardown, CI-able exit codes).
