> **SUPERSEDED, 2026-10-19.** Reflects the project as of 2026-08-04. Replaced by
> [`docs/PROGRESS.md`](../PROGRESS.md) (live state) and [`docs/track/`](../track/) (the plan).
> Known stale: §1 says bootstrap training is "currently running". It stopped at epoch 32/60 on
> 2026-08-02. It also links `SAFEWATCH_DESIGN_REDO_KICKSTART_PROMPT.md`, which is not in the repo.
> Every open item below is carried into `docs/track/SYSTEM-ANALYSIS.md` §6.

# SafeWatch — Continuation Plan

> Consolidates where things actually stand across every companion doc, cross-checked against real
> code/directories this session rather than carried forward from memory. Supersedes needing to
> reconcile `FUNCTIONALITY_REVAMP.md`, `CAMERA_AGENT.md`, `DESIGN_AND_HOSTING.md`,
> `AUDIT_AND_MAINTENANCE.md`, `MODEL_TRAINING.md`, and `DETECTION_RELIABILITY.md` individually to
> know what to do next — this doc is that reconciliation, done once, dated to this session.

---

## 0. Correction to prior status

`DESIGN_AND_HOSTING.md` §3.6 (Live Cameras) was flagged as unbuilt in an earlier status — it's
actually fully implemented (real `hls.js` wiring, per-camera tiles). Off the remaining-work list.

## 1. Currently running

Bootstrap helmet training, resumed from checkpoint after the earlier DataLoader crash, in progress
at the time of this doc. Check actual current status rather than trusting a specific epoch number
carried over from a status report — that's a point-in-time fact that goes stale immediately.

---

## 2. Priority 1 — do this first, fully unblocked

**The A1a rename script.** Datasets 1/2/3 (321 real images) still need `torso`→`vest`,
`legs`→`suit`, `steel-toe`→`boots` renamed, `eyeshield` kept as-is, `person`/`head` dropped from
the PPE-class output (per the A0/A1a decisions already made — `person` stays as an auxiliary class
elsewhere, just not in this rename's output). **This is the single highest-leverage thing to build
right now** — it doesn't touch the camera, doesn't need training to finish, and it's what turns 321
already-labeled real images into actual usable production training data. Nothing is blocking this.

---

## 3. Priority 2 — other unblocked work (parallel tracks)

### 3a. Design redo
Per `SAFEWATCH_DESIGN_REDO_KICKSTART_PROMPT.md` — `DESIGN.md` enforcement across every screen, the
mandatory screenshot-compare-refine loop, light/dark mode, the informative Dashboard Home redesign,
and the new pages (Analytics, Camera health, Student profile, Activity feed, Settings). Fully
independent of training/camera work — run in parallel.

### 3b. Quick backend/ops wins (all unblocked, all small)
- **Push the composite DB indexes to the production Aiven database.** They exist in local
  `schema.sql` but were never applied where it actually matters.
- **Add rate limiting to the login endpoints** — flagged in the last audit pass, still open.
- **Two decisions, not code — make the call, then implement it:**
  - Storage retention window (`AUDIT_AND_MAINTENANCE.md` §1.1a) — bigger question now than when
    first flagged, since this session's cropping feature doubled the image volume behind it.
  - Continuous vs. schedule-scoped recording (`CAMERA_AGENT.md` §6.2).
- **Decide whether to enable the storage-cleanup script.** It's built but deliberately not
  scheduled — deletion isn't reversible, so this was left for an explicit go-ahead rather than
  turned on by default.

### 3c. Prep, don't complete: `ppe_detector.py`'s `CLASSES` list
Still on the old 10-class taxonomy (`eyeshield_improper`, `head`, `torso_proper`, etc.). This
can't fully update until a new-taxonomy model exists to point it at — which needs the rename
script (Priority 1) and a fine-tuning pass. Don't forget this step once that model exists; it's
easy to ship a retrained model and leave the detector pointed at the old class list.

---

## 4. Blocked on the physical camera measurement (still open — see below)

Grouped here so it's not scattered across six docs. None of this should be started until the
camera's tilt/yaw is measured and reported:
- `A2` steps 3–5 — running the bootstrap model over real footage, correcting it, fine-tuning the
  production model (also needs Priority 1's rename script done first regardless).
- `DETECTION_RELIABILITY.md` Fix 2/3's real calibration and §5's Verify checklist.
- `MODEL_TRAINING.md` C3 — the actual tilt/yaw measurement itself, and the walking-student
  before/after test.
- `CAMERA_AGENT.md` — actual Raspberry Pi + camera deployment (code/scripts already built, just
  not physically deployed), plus §6.3's check that `cloudflared` actually tunnels the RTSP relay
  correctly.
- `FUNCTIONALITY_REVAMP.md` §2.9 — measuring `AIserver`'s real sustained throughput with actual
  cameras posting, not simulated load.
- `DESIGN_AND_HOSTING.md` §4.4 — confirming the five public hostnames/tunnel survive access from
  outside the local network. Needs a real deployed host PC + domain; still local-dev only.

## 5. Standing gap, not newly found

Zero automated tests anywhere in the repo — flagged in the original audit pass as its own
substantial project, still true, still not started. Not urgent relative to the above, but not
forgotten either.

---

## 6. Ground rules

- Priority 1 (the rename script) and Priority 2 (design redo, ops quick wins) can all proceed in
  the same session, in parallel — none of them depend on each other or on the camera measurement.
- Don't start anything in section 4 before the physical measurement is done and reported.
- The three decisions in 3b need an actual answer from the user, not a silent default — surface
  them, don't resolve them unilaterally.
- For anything not covered by this doc's summary, the original companion doc is still the source
  of detail — this doc is the priority/status layer on top, not a replacement.