# TRACK-RULES.md — Scope Boundary, Gates, Definition of Done

Read alongside the root `CLAUDE.md`. This file adds track process and relaxes nothing already in
force.

## 1. Scope boundary

**In scope:** everything in `SYSTEM-ANALYSIS.md` §3–§6. That covers security and privacy, pipeline
correctness, the PPE model and taxonomy, hardware and calibration, the dashboards' design redo plus
the new pages in `docs/specs/SAFEWATCH_DESIGN_AND_HOSTING.md` §3.9–3.11, and deployment.

**Don't touch as part of this track. Design around these:**
- **The tracklet / multi-frame confirmation architecture** (`app/tracklet.py`, `app/presence.py`,
  `app/reliability.py`). D-3 and D-4 **bound** it: cap memory, cap duration, flush on idle. They
  don't replace it. Identification from the best frame plus PPE aggregated across the track is
  correct.
- **The policies already ruled on:** undetermined PPE reads as `UNKNOWN`, never `COMPLIANT`. A
  violation with no schedule becomes an unsupervised alert, not dropped. Overlapping schedules on
  the same camera are rejected. Same-sighting dedup uses a 300s window.
- **Thresholds**, except through the measured path (`CLAUDE.md`).
- **The hand-built dashboard shell, FrozenRouter transitions, and the Aurora licence terms**
  (README credits).

**Rulings that change scope.** Ask, don't assume:
- **R-1 Roster model (D-6):** add `schedule_students` (or `sections` + `section_students`) vs keep
  the global roster.
- **R-2 Recurrence (D-9):** recurring schedules vs one-off rows.
- **R-3 Repo visibility (S-7):** private vs public-but-scrubbed.
- **R-4 Crop delivery (S-6):** signed URLs vs public buckets.
- **R-5 Retention window**, **R-6 continuous vs schedule-scoped recording**, **R-7 enable the
  cleanup schedule**.
- **R-8 Live-view auth (S-2):** MediaMTX JWT/HTTP auth vs proxying HLS through APIserver.
- **R-9 DECIDED by the user, 2026-10-19:** detection runs only in class windows; unsupervised alerts
  are retired. This supersedes Functionality §2.8.
- **R-10 Lead time:** how long before the start detection begins (the user's example implies about
  30 min). Global or per schedule?
- **R-11 Back-to-back classes:** how the next class's lead window treats the end of the current one.
- **R-12 Naming backfill:** when a teacher names an unknown seen during a class, does that sighting
  become the student's attendance for that class?

## 2. Privacy gate (P1) and production gate (P2)

These are repeated from `CLAUDE.md` because they are the two that would hurt real people:
- **P1:** nothing containing a real student (frame, crop, screenshot, embedding, log line with a
  name) gets committed, pasted into an external service, or put in an artifact. **The repo is
  public.** Screenshots use seeded fixture students only.
- **P2 / G11:** no write to a live system without an explicit yes, given for that specific action.

## 2a. Privacy permissions granted by the user (2026-11-09)
- **Sending dataset images and video frames to Claude** for analysis and annotation is allowed (the
  user asked for it). They are still never committed, published or put in an artifact.
- **Kaggle:** upload as a **private** Kaggle dataset only. Every upload is a G11 action, so ask
  first. Never make a Kaggle dataset or notebook public while it contains real people. The notebook
  code lives in the repo (`scripts/kaggle/`); the data never does.

## 2b. Figma is the design source of truth (user, 2026-11-09)

The user has the **UI theme and pages for the whole system designed in Figma.**
- **Use Figma's components, tokens and design details.** Where Figma and `DESIGN.md` disagree,
  **Figma wins**, and `DESIGN.md` is updated to match (the repo-wins rule applies to code, not to
  the design source).
- **Build pages Figma doesn't have only when they're needed:** pages missing entirely (e.g. Replays
  under R-14, if it isn't in Figma) and parts missing from a designed page. Build them from
  Figma's existing components and tokens so they look native. Never invent a new style.
- **Source:** `Thesis UI.zip` at the repo root (107 PDF frame exports, gitignored). The page-by-page
  map and the missing pages are in `docs/track/FIGMA-INVENTORY.md`. Compare each Playwright
  screenshot against the rendered PDF frame of the same name.

## 2c. Figma is the scheme, not the ceiling; real-API testing (user, 2026-11-09, mid-S6)

- **UPDATE (user, 2026-11-09, later the same night): ALL Figma page layouts count as bland.**
  Every page is re-laid out from real online templates (admin-dashboard / data-table / detail /
  settings / auth templates such as Untitled UI, shadcn blocks, TailAdmin, Tremor), with new
  components (KPI cards, charts, timelines, drawers, tabs, empty states). Figma keeps only the
  colours, brand, fonts, page list and content (what each page must show). Matching a Figma
  frame's layout is not a goal any more.
- **Figma gives the scheme:** colours, brand, fonts, page list and content. Where a Figma
  frame (or a page Figma lacks) looks plain, generic or bland, **on ANY page**, improve on it
  with the same technique used for the login (user, 2026-11-09): search online for proven
  template layouts for that kind of page, pick one, and rebuild it with Figma's tokens and
  components. Use proven
  layouts from public templates (e.g. Untitled UI split-screen auth, dark control-room
  dashboards), rebuilt with Figma's tokens, never copied with another product's branding.
  "Matches the Figma frame" alone is no longer a PASS; the page also has to look finished and
  intentional to the user's eye. Record the template reference in the screen register Note.
- **Every page is tested against the real APIserver responses** (fixture data in the dev DB),
  never mocked JSON: each data state is produced by the live API (populated, empty, 4xx, offline
  via a blocked route), and every action the page offers is exercised end to end (the row in the
  DB, or the response body, is the proof, per G8). A page whose action has no API yet is FAILED
  until the endpoint exists.

## 3. Screenshot gate (S6, and any screen touched earlier)

**No page passes until Claude has taken a Playwright screenshot, viewed it (Read the PNG), and
judged it matching** the Figma frame, or for a page Figma doesn't have, Figma's components and
tokens. Repeat until it matches. "It compiles" or "the diff looks right" is never a pass. The
register records the screenshot paths, the Figma frame compared against, and the number of passes.

- **Viewport 1440×900, both themes** (dark is the default; light via `[data-theme="light"]`).
  Teacher Portal is also checked at 390×844 (teachers use phones).
- **Folders:** `design/before/` (**captured in S0.3, a one-shot chance**), `design/after/` (at PASS),
  and `design/comparisons/` (before|after side by side). All three are committed and contain
  **fixture data only**. `design/screenshots/` holds disposable captures and is gitignored.
- **Naming:** `<app>-<screen>-<theme>.png`, where app ∈ {`admin`, `teacher`}. Example:
  `teacher-unknowns-dark.png`.
- **The design source of truth is `DESIGN.md`** (named aesthetic, banned list, tokens). The
  conformance note checks DESIGN.md's "Every screen" items: no banned items, tokens used
  consistently, animations actually animating, the right app's accent, and identical status colours
  across both apps.

### PASS / FAILED / DEFERRED, defined once
- **PASS:** BEFORE and AFTER shots in both themes are on disk, the conformance note is written, all
  data states are covered (loading, empty, error, populated, many rows, live update), and someone
  looked at it in a real browser.
- **DEFERRED:** a decision made **with the human**, with a reason and an owner. A screen you simply
  didn't get to isn't DEFERRED. It's FAILED.
- **FAILED:** anything else. FAILED is a recorded status, not something to avoid by lowering the
  bar.

## 4. Definition of done, per defect or security item

- [ ] Reproduced on the running stack, with what was seen written in the register
- [ ] The `SYSTEM-ANALYSIS.md` entry confirmed or corrected (with a date)
- [ ] A regression test that was **seen failing** before the fix
- [ ] The fix, applied to **both** apps where a component is duplicated
- [ ] The G8 signal observed live
- [ ] Register row updated and phase box ticked **in the same commit**

## 5. Redo capability

Every screen and every pipeline stage must be redoable without unpicking the rest:
- Screens use **tokens** (`globals.css` variables → `tailwind.config.js`), never literal colours
- Screens use **shared components**, never local copies. The two apps' twin components stay in sync
  (consider extracting a shared package in S6 if drift keeps recurring)
- **Data fetching stays out of the component tree** (`src/lib/api.ts` plus hooks)
- Pipeline stages stay as separate modules (`tracklet`, `presence`, `reliability`, `crops`,
  `quality`) with pure functions S1 can test without a model or a DB
