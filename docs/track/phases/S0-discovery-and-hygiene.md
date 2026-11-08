# S0 — Discovery and Hygiene

**Goal:** know what is actually there before changing anything. **No product changes in S0**, apart
from landing the existing WIP and fixing docs.

## S0.1 — Land the work in progress
- [ ] Review the 34 modified dashboard files (DESIGN.md redo). Run `npx tsc --noEmit` and
      `npx next build` in both apps, reading `${PIPESTATUS[0]}`, then open each changed screen once
- [ ] Commit them in logical units on a branch `design-redo-wip` (or `main`, if the user rules so).
      Never commit `.claude/settings.json` as it stands (it holds local test passwords, see S-7)
- [ ] Decide what to do with the 3 untracked `package-lock.json` files: commit them for
      reproducible installs, or gitignore them. **Ruling**
- [ ] Ask about pushing the 15 unpushed commits. That's **G11**, because the repo is public

## S0.2 — Resolve every SUSPECTED item
- [ ] **D-2:** read-only `SELECT @@global.time_zone, @@session.time_zone, NOW(), UTC_TIMESTAMP()` on
      Aiven, and the same on the local test MySQL. Record the result in SYSTEM-ANALYSIS with a date
- [ ] **S-2:** pin the MediaMTX image version, then confirm from its docs/defaults whether an
      unauthenticated client can read HLS and publish RTSP. Show it with a local `curl` /
      `ffmpeg -re ... rtsp://localhost:8554/camera_x` against the dev container
- [ ] **S-6:** check whether the Supabase buckets `unknown-clips` and `attendance` are public
- [ ] **D-12:** confirm the host PC's OS and whether `network_mode: host` works there
- [ ] **D-4:** estimate the real footprint: average JPEG size from the camera × frames per track at
      2s cadence

## S0.3 — BEFORE shots (one chance only)
- [x] Seed fixture data (`seed-dev-data.js` logins + new `seed-fixtures.js`: Test Students, `[FX]`
      classes, silhouette crops; refuses a non-local DB), **no real students (P1)**. 2026-11-09
- [x] Capture all 15 screens at 1440×900 in dark and light into `design/before/`, plus the Teacher
      Portal at 390×844. Name them `<app>-<screen>-<theme>.png`. 2026-11-09: 44 shots, viewed, fixture-only.
      Taken of the working tree (uncommitted S0.1 WIP included), dashboards on :3100/:3102
- [x] Add `design/screenshots/` to `.gitignore`

## S0.4 — Doc hygiene (`REPO-HYGIENE.md` "Still to check")
- [ ] README: correct the helmet claim and the deployed-model claim
- [ ] SETUP.md: banner the Render sections in place
- [ ] Documentation.md: update §4.1 and §7, or banner them
- [ ] AUDIT_LOG.md: add a 2026-10-19 entry pointing at SYSTEM-ANALYSIS.md
- [ ] Create `docs/predated/README.md` with a row for SAFEWATCH_CONTINUATION.md
- [ ] Create root `memory.md` (durable runbooks: local stack, Docker test MySQL, training venv)

## S0.5 — Build the registers in PROGRESS.md
- [ ] Security register S-1 to S-8, with S0.2's results
- [ ] Defect register D-1 to D-23, with S0.2's results
- [ ] Screen register: confirm the 15 screens from `find client/*/src/app -name page.tsx`
- [ ] Endpoint register: 28 APIserver + 7 AIserver routes, each with its 5 minimum cases

## S0.6 — Rulings
- [ ] Ask R-1 to R-8 (`TRACK-RULES.md` §1), each with a recommendation. Record the answers in
      PROGRESS → Open rulings
