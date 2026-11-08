# SafeWatch — Audit Mode, Git Discipline, README & License

> Third companion doc, alongside `SAFEWATCH_FUNCTIONALITY_REVAMP.md` (bugs/gaps),
> `SAFEWATCH_CAMERA_AGENT.md` (Raspberry Pi ingestion + live view/recording), and
> `SAFEWATCH_DESIGN_AND_HOSTING.md` (visual redo + hosting). This one covers three standing
> practices that apply across all of it: a repeatable audit procedure, commit discipline, and a
> proper README + license for the repo (neither exists yet — the repo currently has no root
> `README.md` and no `LICENSE` file).

---

## 1. Full audit mode

A defined, repeatable sweep — run it once after Phase 1 (functionality fixes) and Phase 2
(design/hosting) are both done, and re-runnable on request any time after ("run a full audit")
since new gaps surface as the system grows.

### 1.1 What it checks, each time

- **Bugs of the same shape already found once.** The functionality doc caught a broken JOIN, three
  places with no de-duplication, an unauthenticated service, and a cascade-delete data-loss risk.
  Audit mode re-checks every route/query/endpoint — including ones not touched in Phase 1 — for the
  same *classes* of problem: tautological or missing JOIN conditions, unconditional inserts where a
  duplicate-check belongs, endpoints with no auth middleware applied, and foreign keys that
  cascade-delete something that's meant to be an audit trail.
- **Gaps not yet raised.** At minimum, check for: input validation on every route that accepts a
  body (are `student_id`, `camera_id`, etc. actually validated as the right type/range before
  hitting a query?), consistent error-handling shape across routes (right now every route file
  hand-rolls its own `try/catch` → `res.status(500).json({error: e.message})` — decide if leaking
  raw DB error messages to the client is acceptable, and centralize if not), N+1 or unindexed query
  patterns as data volume grows, secrets or credentials committed anywhere in the repo history, and
  **the complete absence of automated tests** — `Documentation.md` and every file reviewed so far
  show zero test coverage on the compliance/attendance logic, which is exactly the logic a school
  would want to trust. Flag this explicitly each audit until it's addressed, don't let it become
  background noise.
- **Documentation drift.** `Documentation.md` was written before the Phase 1/2 fixes — after each
  phase, re-read it against the actual current code and update anything that's now inaccurate
  (e.g. once section 1's real-time bridge is built, §4.2's Socket.IO description needs to say what
  actually emits the events now, not "conceptually"; once the four missing pages are built, §7's
  gap list needs those removed).

### 1.1a Dataflow audit — one ongoing gap found tracing the full pipeline end to end

Walking the whole path (camera → Pi → `AIserver` → DB/Storage → event bridge → `APIserver` →
Socket.IO → dashboards → teacher enrollment) surfaced several items — most turned out to be
concrete, fixable-now bugs and were moved into `SAFEWATCH_FUNCTIONALITY_REVAMP.md` §2.5 (per-camera
key note), §2.8 (off-schedule violations), §2.9 (concurrency ceiling), and §1 (event-push
resilience), since that's where a numbered bug with a Fix and a Verify belongs. One item is
genuinely a recurring lifecycle check rather than a one-time fix, so it stays here:

- **Storage retention has no policy anywhere, and it keeps growing as a problem.** Supabase Storage
  (unknown clips, attendance thumbnails) and now `media-server/`'s local recordings
  (`SAFEWATCH_CAMERA_AGENT.md` §6.2) both grow unboundedly with no stated cleanup. Define a
  retention window for each — they don't have to match each other — and re-check actual usage
  against it on every audit pass, since "define it once" isn't the same as "it's still being
  enforced six months later."

### 1.2 What it produces

- Fixes for anything actionable in the same pass (same minimal-diff, verify-before-moving-on
  discipline as the other two docs).
- An **`AUDIT_LOG.md`** at the repo root — append a dated entry each time audit mode runs: what was
  checked, what was found, what was fixed, what's flagged for later (with a reason it wasn't fixed
  now — out of scope, needs a product decision, etc.). This is the running history; don't overwrite
  previous entries.
- An updated `Documentation.md` reflecting the current, post-fix state of the system.

---

## 2. Git commit discipline

Applies to every phase in every doc, not just this one:

- **One logical change per commit.** A bug fix, a page build, a design-token change, a doc update —
  each is its own commit, not batched into one end-of-session commit. This mirrors the phase-by-
  phase verify discipline already established: if a fix is worth verifying on its own, it's worth
  committing on its own.
- **Message format:** `<type>: <what changed>`, types being `fix`, `feat`, `docs`, `chore`, `style`
  (visual-only changes), `refactor`. Body (when the summary line needs more context) references
  the specific section this traces back to, e.g.:
  ```
  fix: correct attendance summary JOIN condition

  routes/attendance.js — GET /api/attendance/summary/:schedule_id joined
  al.student_id to itself instead of s.id, producing wrong per-student
  totals. See SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.1.
  ```
- **No secrets, ever, in a commit** — double-check `.env` files stay out (the existing `.gitignore`
  should already cover this; confirm it does before the first commit of this pass, don't assume).
- **Don't rewrite history** on anything already pushed — if a mistake needs correcting, a new
  commit fixing it, not a force-push.

---

## 3. README and license

Neither exists at the repo root today — this is new, not a revamp of something broken.

### 3.1 README.md — structure
- **What SafeWatch is** — a tightened version of `Documentation.md` §1 (a few sentences, not the
  whole doc — link to `Documentation.md` for the full system reference rather than duplicating it).
- **Architecture** — the diagram from `Documentation.md` §2, updated for the current hosting setup
  (host PC + free Cloudflare Tunnel for public access + Tailscale for admin — per
  `SAFEWATCH_DESIGN_AND_HOSTING.md` §4) rather than the original Render-based one.
- **Quickstart** — the shortest path to running it locally; link to `SETUP.md` for the full
  step-by-step rather than duplicating it here.
- **Tech stack** — one line per major piece (FastAPI/YOLO26m/InsightFace, Express/Socket.IO/MySQL,
  Next.js ×2), so a reader doesn't have to open every folder to know what's in use.
- **Credits / third-party notices** — anything adopted from `SAFEWATCH_DESIGN_AND_HOSTING.md` §2
  (the dashboard starter, react-bits, Sonner, etc.) gets a line here with a link to its source repo.
  This isn't optional politeness — MIT (which all of those are licensed under) requires the
  original copyright notice to be preserved in copies of the code; if any component is copied in
  rather than installed as a package, keep its original license header intact in that file *and*
  list it in this section.
- **License** — a short statement plus a link to the `LICENSE` file (full text lives there, not
  copy-pasted into the README).

### 3.2 LICENSE — decide, then use the complete text
No license currently exists for this repo, so this is a real decision, not a formality:
- **MIT is the natural default** here — permissive, compatible with every third-party piece being
  pulled in for the design pass (all MIT-licensed), and the simplest choice if the goal is "usable
  and shareable with minimal friction" rather than protecting the code commercially.
- Whichever license is chosen, **use its complete, unmodified legal text** in the `LICENSE` file —
  not a summary, not just the name. For MIT specifically, that's the standard short-form text with
  the copyright line filled in (year + holder name) — don't paraphrase or abbreviate it.
- If this is meant to stay closed / not be redistributed at all (a real possibility for something
  handling student biometric data), say so explicitly instead of defaulting to MIT — a permissive
  license on a face-recognition attendance system for minors is a decision worth making
  deliberately, not by default. Flag this choice for confirmation rather than picking silently.

**Verify:** `LICENSE` exists at the repo root with complete legal text (not a stub), `README.md`
exists and every internal link in it (to `Documentation.md`, `SETUP.md`) actually resolves to a
real file in the repo.