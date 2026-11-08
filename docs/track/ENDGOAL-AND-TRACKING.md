# ENDGOAL-AND-TRACKING.md — What "Done" Means, and How to Always Know Where You Are

## Part 1 — The end goal

**SafeWatch is done, for this track, when a teacher can run a real class in the workshop and get
three things without touching the database or asking anyone:**
1. **Attendance that's correct**: the right students, in the right class, at the right time.
2. **PPE violations that are real**: confirmed across frames, attributed to a person even when that
   person isn't recognised.
3. **The assurance that nobody outside the school can see the students.**

### The six conditions of done

1. **Nobody outside can see a student.** S-1 to S-8 are closed or have a recorded ruling. Sockets,
   live video, crops and the API are each authenticated and scoped. This was tested by **trying to
   break it**, not just by using it correctly.
2. **A class session produces correct attendance, from students walking past at normal pace.**
   D-2, D-3, D-6 and D-16 to D-20 are fixed. A student who walks through without stopping is
   recognised at a rate measured by the S5.5 walk-through protocol, logged inside their own
   class's roster, and their row reaches the teacher's dashboard live. A violation is attributed to
   the right person.
3. **PPE checking works on a real model.** A deployed `models/ppe.pt` whose `model.names` matches
   `ppe_detector.CLASSES`, checked at startup, on the A0 taxonomy including helmet (D-5). D-7 is
   closed, so violations by people who aren't recognised are recorded too.
4. **Thresholds are measured, not guessed.** Each threshold in `CLAUDE.md` either has a calibration
   output from the real camera behind it, or is listed in the sign-off as uncalibrated. **Never
   quietly left as the default.**
5. **There is a safety net.** S1's suites run with one command and cover pipeline logic, the
   authorisation matrix, and every endpoint's minimum cases. Every fixed defect has a regression
   test that **was seen failing first**.
6. **The system tells the truth about itself.** Docs match the code. README makes no claim the model
   doesn't support. Predated docs are archived and bannered. Every screen in the register is PASS
   or has a recorded reason.

### What is explicitly NOT part of done

- Multi-machine scaling of AIserver (one PC by design, and see the single-worker rule)
- Admin self-signup (seeding the first admin manually is by design)
- Push notifications or mobile apps
- Re-architecting the tracklet and reliability design (bound it, don't replace it)

### The one-sentence test for any proposed work

*"Does this make a real class session more correct, safer for the students, or less dependent on
someone fixing things by hand?"* If not, it goes in the backlog, not this track.

---

## Part 2 — Always knowing where you are

### 2.1 The phase map

| # | Phase | Goal | Gate to leave it |
|---|---|---|---|
| **S0** | Discovery and hygiene | Know what is actually there. **No product changes** | WIP landed, SUSPECTED items resolved, BEFORE shots taken, registers built, rulings asked |
| **S1** | Test harness | Make "it works" repeatable | One command runs pytest + API suites. Authorisation matrix written (failing) |
| **S2** | Security and privacy | Close S-1 to S-8 | Each one fixed, tested **by attack**, and verified on the wire |
| **S3** | Pipeline correctness | Correct attendance and violations | D-1 to D-4, D-6 to D-8, D-10, D-11 fixed, each with a regression test and live verification |
| **S4** | PPE model | A real model on the agreed taxonomy | `ppe.pt` deployed, startup class check passes, eval numbers recorded |
| **S5** | Hardware and calibration | The real camera, real numbers | Pi running, thresholds calibrated, throughput measured. **Blocked on the camera** |
| **S6** | Design redo and new pages | Every screen through the gate | Screen register all PASS, or DEFERRED with a reason |
| **S7** | Deploy and sign-off | Close it out | Host PC live, migrations applied (P2), docs current, sign-off committed |

**Why this order.** It is the same logic EngiRent used. **Defects come before cosmetics:** a
beautiful dashboard that leaks students' faces is still broken. **Tests come before fixes**, so each
fix can be proven rather than assumed. **Security comes before correctness**, because S-1 exposes
data the moment the tunnel is up. S5 can start whenever the camera is available, and S4.1 (the
rename script) can run in parallel with S1–S3 because it touches no shared files.

### 2.2 The status line: required at the start of every response

```
[S2 · Security · 3/6 sections · sec 4/8 · defects 2/15 · screens 0/15 PASS · G1 debt 0]
```

Format: `[phase · name · sections done/total · security closed/total · defects fixed/total · screen register · unverified chunks]`

If you can't fill in the numbers, `docs/PROGRESS.md` is stale. Fix that first. Write `?` for a total
that hasn't been enumerated yet. Never guess one.

### 2.3 The registers: the actual source of truth

They live in `docs/PROGRESS.md`. S0.5 builds them and they are updated continuously:
1. **Security register**: S-1 to S-n. Confirmed? Fixed? Attack test? Verified on the wire?
2. **Defect register**: D-1 to D-n, plus anything a sweep finds. Reproduced? Fixed? Test seen
   failing, then passing?
3. **Screen register**: all 15 screens. BEFORE shot? Template row? AFTER shot? Both themes?
   PASS/FAILED/DEFERRED? Pass count?
4. **Endpoint register**: 28 APIserver routes and 7 AIserver routes. Minimum cases: 401 without a
   token, 403 for the wrong role, 403 for **the wrong owner**, 400 on malformed input, then the
   happy path.

**A phase can't be marked complete while its register rows are blank.**

### 2.4 When to surface something, and when to just keep going

**Default: keep working.** Findings, fixes and register changes go in `docs/PROGRESS.md`.

**Surface immediately:**
1. **Blocked**: say what's blocked, what would unblock it, and what is still moving meanwhile.
2. **A ruling that changes hours of work.** The list is in PROGRESS → Open rulings.
3. **A security or privacy finding**: fixed *and* reported, never batched.
4. **Context is filling** (`CLAUDE-CODE-PLAYBOOK.md` §2).
5. **A P2 action**: anything written to a live system, or anything irreversible.
6. **A previous report was wrong**: correct it as soon as you know.
7. **A doc conflicts with the repo in a way that changes the plan.**
8. **A phase boundary.**

**Don't interrupt for** a section finishing, a defect fixed and recorded, a doc corrected, or a
sweep that came back clean. **The bar is: could the human act on it?**

### 2.5 End-of-phase checkpoint

Status line. What was **run** and what was only **inspected**. Register changes. Open rulings. What
the next phase does first. The phase report (`node tools/phase-report.mjs`). Then update PROGRESS,
write the continuation note, and `/clear`.

### 2.6 The end-of-session question

> **"Which parts of this did you actually run, and what are you unsure about?"**

Answer it whenever the work stops: at a phase boundary, a blocker, a `/clear`. Not after every
chunk.
