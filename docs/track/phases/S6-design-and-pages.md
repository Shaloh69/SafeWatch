# S6 — Design Redo and New Pages

**Goal:** every screen through the gate in `TRACK-RULES.md` §3. The rules come from `DESIGN.md`.
The detail spec is `docs/specs/SAFEWATCH_DESIGN_AND_HOSTING.md` §3. Runs after S2/S3 because they
change what screens show (sockets, pagination, roster, violations).

## S6.0 — Figma intake (TRACK-RULES §2b)
- [x] Figma access: `Thesis UI.zip` at the repo root (107 PDF exports, gitignored), all rendered
      and viewed 2026-11-09 (`docs/track/FIGMA-INVENTORY.md`)
- [x] (R-18..R-22 decided 2026-11-09) Map every Figma frame to a screen-register row. List the pages Figma **doesn't** have and
      confirm that list with the user. HALF MET: mapping and the missing-page list are in
      FIGMA-INVENTORY.md; R-18 to R-22 are waiting on the user
- [x] (2026-11-09: colours from PDF vectors, fonts by eye) Figma's PDF exports carry no token values. Sample colours, fonts and sizes from the PDFs
      (vector data via PyMuPDF), or ask for a Dev Mode token export
- [x] Import Figma's tokens into `globals.css` / `tailwind.config.js`; update DESIGN.md to match Figma (2026-11-09)

## S6.1 — Foundation
- [ ] Tokens: every colour comes from a `globals.css` variable, and a grep for hex literals in
      `src/` returns 0 in both apps (2026-11-09: only the now-unused Aurora files + one doc comment remain)
- [x] Light/dark toggle works and persists on every screen (§3.8) (2026-11-09: header toggle in the shared shell + Settings; reload-persistence verified)
- [x] Twin-component drift check: diff the shared components between the apps and reconcile them.
      Decide whether to extract a shared package (2026-11-09: 16 twin files byte-identical via `cmp`; kept as copies, a shared package is optional later)

## S6.2 — Existing screens (15). One register row each, PASS/FAILED/DEFERRED
- [x] Admin: login, dashboard, attendance, cameras, live-cameras, schedules, students, teachers (all PASS 2026-11-09)
- [x] Teacher: login, dashboard, attendance, live-cameras, schedule, students, unknowns (all PASS 2026-11-09)

## S6.3 — Dashboard Home redesign (§3.9) and Schedules table + drill-down (§3.11)
- [x] Admin and Teacher home show live, informative state (today's sessions, present/absent,
      violations), not four flat buttons (2026-11-09, PASS, live socket refresh verified)
- [x] A schedules data table with a detail page (2026-11-09: week grid + department list + detail sheet, PASS)

## S6.3b — Replays (replaces Live Cameras in both apps, R-14)
- [x] Per-class event timeline (filter by student / Unknown / PPE violation) (2026-11-09: from `/api/events`, empty-filter state verified)
- [x] Clip player with a canvas overlay drawing boxes and labels from the event JSON (R-15),
      toggles for PPE boxes, and names that update live after an Unknown is named (2026-11-09:
      `ReplayPlayer.tsx` twin, requestVideoFrameCallback-synced, letterbox-aware; naming via the API
      relabelled the open clip by socket with no reload; PPE toggle halves drawn pixels; PASS)
- [x] The Unknowns page links each Unknown to its clip(s) so the teacher sees them walking, not
      just a crop (2026-11-09: the detail sheet in both apps embeds the walk-by player with a
      switcher for several walk-bys, "Open in Replays" deep link and back via `?open=`; also for
      attendance rows; `event_ids` on `/api/unknowns` + `/api/attendance`, S-3 scoped; PASS)
- [ ] "Processing…" state for classes not yet processed, with the backlog estimate (2026-11-09 PART:
      "Class in progress" / "Not processed yet" / "clip can't be played" / API-down states verified
      from real DB changes; the backlog estimate waits for the worker's `processing_jobs`)

## S6.4 — New pages (§3.10). Each one gets a register row first
- [x] Request access (R-19 amended): public Teacher Portal page → admin approval in Alerts; account
      created on approve from the password the requester chose (2026-11-09, PASS; API 24/24, UI 18/18)
- [x] Student profile page, both apps (2026-11-09, PASS; 13/13 live, shots read)
- [x] Analytics · Camera health (Activity feed = Alerts, Settings PASS 2026-11-09 session 1; **Analytics PASS
      2026-11-09 session 5**: `/api/analytics` 23/23, UI 16/16, both apps; **Camera health PASS 2026-11-10**:
      `/api/cameras/health` 15/15, UI 8/8; backlog shown as "Not tracked" until the S3.0 worker's processing_jobs)
