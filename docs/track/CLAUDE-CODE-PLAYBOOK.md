# CLAUDE-CODE-PLAYBOOK.md — Practices, Context Management, Gates, Prompt Templates

Adapted from EngiRent's playbook, which came from Anthropic's Claude Code best practices plus two
recorded context-degradation incidents. The gates are carried over **as gates** because EngiRent
showed that reminders alone don't work: degradation happened twice, and both times the human
noticed before the model did.

---

## 1. The loop: Explore → Plan → Implement → Verify

- **Explore.** Read before writing: the phase file, the register row, the code. Don't start editing
  to find out what's there.
- **Plan.** For anything touching more than one file, state the plan before editing.
- **Implement.** Small commits, one logical change each, ticking the phase box in the same commit
  (G9).
- **Verify.** Watch it run. For SafeWatch, "watching it run" means the HTTP response from the live
  process, the row in the DB, the event arriving on a socket client, the page in a browser at both
  themes, or a log line from **inside** the code path. A clean `tsc` is necessary and nowhere near
  enough.

---

## 2. Context management

The track spans eight phases and two languages, so it won't fit in one context window. Clearing is
expected; losing the thread isn't.

- **Before any `/clear` or session end:** update `docs/PROGRESS.md` with the current phase, register
  changes, blockers, and the **next concrete step**. Write enough that a version of you with no
  memory could resume correctly. Include the *why* and the dead ends already ruled out.
- **Starting a session:** read `CLAUDE.md`, then `docs/PROGRESS.md`, then `TRACK-RULES.md`, then
  the current phase file. That's all. Resume from "next concrete step".
- **One phase per session** is the target. Split S3 and S6 by section, not by how much context is
  left.
- **Clear at natural boundaries:** the end of a section, a defect, or a screen. Never in the middle
  of a migration or a fix.
- **Keep PROGRESS small** (the size rule in `CLAUDE.md`). A continuity file too big to re-read
  cheaply has stopped doing its job.
- **Subagents only for parallel read-only sweeps** (e.g. "find every route that takes a
  schedule_id"). Never for parallel writes to the same files.

### 2.1 The six symptoms of degradation (watch your own output)

1. **Re-deriving** a decision already made this session
2. **Summaries getting vaguer**: "updated the route" instead of naming what changed and why
3. **Losing the rules**: dropping the status line, skipping a screenshot, forgetting P1
4. **Drifting toward agreement**: accepting a doc's claim without checking it against the repo
5. **Batching**: three fixes at once "to save time". This is the most dangerous one because it
   feels efficient
6. **Skipping verification**: reasoning that a change is obviously fine instead of watching it run

**What to do:** finish the current unit, update PROGRESS fully, say it out loud ("symptom 3: I
dropped the status line twice, clearing now"), then `/clear`. Don't push through to finish the
phase first. A degraded phase-end is worse than a clean mid-phase break with good notes.

---

## 3. Hard gates: these are not reminders

Each one can be checked by someone else, from the repo, without asking how the session felt.

### G1 — Verification-debt ceiling: at most ONE unverified chunk
A chunk is one logical change that could be observed running. **Before starting a second chunk
while the first is unverified, stop and say so.** Verification blocked by an offline camera, a
permission refusal or a missing credential **still counts as unverified**, and that's exactly when
the ceiling binds. Name the unblock, then pick work whose verification isn't blocked.
*Check:* the count of built-but-not-seen rows in PROGRESS is ≤ 1, and it appears in the status line.

### G2 — Phase-start ritual
**No implementation edit in a phase** until PROGRESS holds a dated, section-by-section table of
that phase's state, derived from the phase file **and the repo**. An instruction to "start with X"
reorders the work. It doesn't waive this.

### G3 — Phase state is never asserted from memory
Any claim that a phase, section or defect is done cites a file:line or a command run **in the same
response**.

### G4 — The status line is unconditional
Every response opens with it, including one-line replies and tool-heavy turns.

### G5 — Self-report degradation without being asked
Run the §2.1 check at every phase-section boundary and log the result in PROGRESS's degradation
log, **including "no symptoms"**. An empty log can't be trusted.

### G6 — Secret sweep before the first commit of a session
```
git ls-files -z | xargs -0 grep -lEI "(password|secret|api[_-]?key|service_key)\s*[:=]\s*['\"]?[A-Za-z0-9_\-]{12,}"
```
**The repo is public.** Also check what's staged: `git diff --cached --name-only` must not include
`.env`, `.claude/settings.json` (it holds local test passwords), images or DB dumps.

### G7 — Ending a session
Don't end or clear until: the registers are current, this session has a degradation-log entry, the
phase file's boxes match what was done (G9), the continuation note is written, the §ENDGOAL 2.6
question is answered, and the phase report (G10) has been shown.

### G7b — The continuation prompt goes IN THE CONVERSATION (user, 2026-11-09)
At every session end, write the next session's continuation prompt to a
`docs/track/CONTINUE-*.md` file **and** paste the full prompt into the final message as one fenced
code block, ready to copy. A path to the file alone doesn't count.

### G8 — Name the distinguishing signal BEFORE you look
Before any verification, write down **the specific observation that would separate success from
failure**. If what comes back isn't that observation, the change is unverified. For this repo:
- A build is proven by `tsc`/`next build`'s **own** exit status (`${PIPESTATUS[0]}`), never by the
  exit status of `| tail`.
- An authorisation fix is proven by the **wrong-owner request returning 403**. The right owner
  getting 200 proves nothing.
- A socket fix is proven by an **unauthenticated client failing to connect**, and an authenticated
  one in the wrong room **not** receiving the event.
- A pipeline fix is proven by a **log line or a DB row from inside the changed path**. "No crash"
  is compatible with the path never running.
- A style change is proven by the **computed value** in the browser, in both themes.

### G9 — Tick the phase box in the SAME commit as the work
Three states, kept distinguishable:
- `- [x]` **done**, with evidence beside it (file:line, a command, or a screenshot path)
- `- [ ]` + **`RULED`**: decided against or deferred, with the ruling
- `- [ ]` + **`OPEN`** or **`BLOCKED`**: outstanding, with the reason or blocker

Markers are written in UPPERCASE (`RULED`, `BLOCKED`, `OPEN`, `HALF MET`, `IN PROGRESS`), because
`tools/phase-report.mjs` matches them case-sensitively and ordinary prose must never count as a
marker. Never bulk-tick. Use `HALF MET` when the work doesn't map cleanly onto the box.

### G10 — Show the phase report at every session end
`node tools/phase-report.mjs`. Paste its output; never write the tally by hand. Read **BLOCKED**
before **todo**, because BLOCKED is what the human has to unblock.

### G11 — Privacy and production gate (SafeWatch's equivalent of EngiRent's hardware gate)
Before any of the following, **stop, say exactly what will happen and how to undo it, and wait for
an explicit yes**:

| Class | Examples |
|---|---|
| Live data writes | Any SQL against Aiven (the index migration, backfills, a schema change) |
| Irreversible deletes | `cleanup_storage.py` without `--dry-run`, Supabase bucket changes, `DELETE` routes against real data |
| Live services | Restarting pm2, cloudflared, MediaMTX or the Pi `systemd` units on the host or the Pi |
| Publishing | `git push` (the repo is public), changing repo visibility |
| Real people | Capturing, storing or committing any frame, crop or screenshot containing a real person |

Approval given earlier in a session doesn't carry over to a later action.

---

## 4. Task handling

- **Test-first where there's a correct answer**: authorisation, dedup windows, PPE aggregation, the
  timezone fix. **Watch the test fail before the fix.** A test that never failed proves nothing.
- **Diff, not the whole file**, on anything touching several screens.
- **Ask when the answer changes hours of work.** That means the Open rulings in PROGRESS, not
  routine implementation choices.
- **Two apps, one change.** Admin Console and Teacher Portal duplicate many components
  (`DetectionThumbnail`, `EnrollmentPanel`, `Skeleton`, `DashboardShell`, ...). A fix to one is
  half done until the twin is fixed too. Grep for the twin before calling it finished.

---

## 5. Prompt templates

### Starting phase N
```
Read docs/track/phases/S<N>-*.md and docs/PROGRESS.md. Open with the status line.
Restate the phase goal, list its sections, name the register rows it should move. If the phase
file conflicts with the repo, say so now. Then write the G2 table into PROGRESS and work the
sections in order without stopping between them. Surface only per ENDGOAL §2.4.
```

### Resuming mid-phase
```
Read docs/PROGRESS.md and the current phase file. Status line, confirm the "next concrete step"
still matches the repo, then continue. Don't redo completed sections; check the register first.
```

### Defect or security work (S2, S3)
```
<ID>. Before fixing: (1) reproduce it on the running stack and describe what you actually saw;
(2) confirm or correct SYSTEM-ANALYSIS.md's entry; (3) name the G8 signal; (4) write the failing
test and show it failing. Then fix, show it passing, verify live, update the register, and tick
the box in the same commit.
```

### Per-screen work (S6)
```
Screen: <name>. Before UI code: confirm the BEFORE shot exists (design/before/), name the DESIGN.md
tokens and shared components it uses, and list the endpoints it calls. Build. At PASS: AFTER shots
at 1440×900 in dark and light, a conformance note against DESIGN.md "Every screen" items 1-3, then
the register row. Fixture data only (P1).
```

### End-of-phase checkpoint
```
Status line. What you RAN vs inspected. Register changes. Open rulings. First step of the next
phase. Degradation check (§2.1). Phase report output. Update PROGRESS and write the continuation
note. Don't start the next phase in this session.
```
