# START HERE — SafeWatch Audit, Fix, Model and Design Track

## What this is

A full pass over SafeWatch, built on `SYSTEM-ANALYSIS.md` (the 2026-10-19 code analysis). It takes
the system from "every piece built and hand-tested in isolation" to "a real class session produces
correct, private, verified results". It replaces the six loose `SAFEWATCH_*.md` plans as the
**priority and status layer**. Those plans now live in `docs/specs/` and remain the source of
**detail** for the sections that cite them.

## Read in this order (first session only; later sessions follow CLAUDE.md's short list)

| # | File | Why |
|---|---|---|
| 1 | `SYSTEM-ANALYSIS.md` | What's there, what's broken (S-1 to S-8, D-1 to D-23), what stays as it is |
| 2 | `ENDGOAL-AND-TRACKING.md` | What done means, the phase map, the status line, the registers, when to surface something |
| 3 | `CLAUDE-CODE-PLAYBOOK.md` | Context management, **gates G1–G11**, prompt templates |
| 4 | `TRACK-RULES.md` | Scope boundary, rulings R-1 to R-8, privacy and production gates, screenshot gate |
| 5 | `REPO-HYGIENE.md` / `FOLDER-STRUCTURE.md` | Where things live, how docs get archived |
| 6 | `phases/S0`–`S7` | One per session, in order |
| 7 | `KICKOFF_PROMPT.md` | Paste into a fresh session to start S0 |

Detail specs (`docs/specs/`), read when a phase section cites them:
`SAFEWATCH_FUNCTIONALITY_REVAMP.md` · `SAFEWATCH_CAMERA_AGENT.md` · `SAFEWATCH_MODEL_TRAINING.md` ·
`SAFEWATCH_DETECTION_RELIABILITY.md` · `SAFEWATCH_DESIGN_AND_HOSTING.md` ·
`SAFEWATCH_AUDIT_AND_MAINTENANCE.md`. Design rules: root `DESIGN.md`.

## The end goal, in one sentence

**A teacher runs a real class and gets correct attendance and real PPE violations, without touching
the database, and nobody outside the school can see the students.**

## Phase order

| Phase | What | Can run in parallel? |
|---|---|---|
| **S0** | Discovery: land the WIP, verify the SUSPECTED items, take BEFORE shots, build the registers, ask the rulings. **No product changes** | — |
| **S1** | Test harness: pytest + API integration on disposable MySQL | S4.1 |
| **S2** | Security and privacy (S-1 to S-8) | S4.1 |
| **S3** | Pipeline correctness (D-1 to D-23) | S4.1, S4.2 |
| **S4** | PPE model: rename, taxonomy, training, deploy | Partly, from S1 on |
| **S5** | Hardware and calibration | **Whenever the camera is available** |
| **S6** | Design redo and new pages | After S2/S3 (they change what screens show) |
| **S7** | Deploy and sign-off | Last |

## Before you start

- [ ] **The 34 uncommitted dashboard files** (the DESIGN.md redo in progress) get landed or
      branched in S0.1, before anything else. Otherwise every later commit tangles with them
- [ ] **15 local commits aren't on GitHub.** Pushing is G11 (the repo is public). Ask first
- [ ] Docker Desktop running (MediaMTX and the disposable test MySQL)
- [ ] Access to the Aiven console, read-only, for the D-2 timezone check (S0.2)
- [ ] Whether the camera and Pi are physically available yet (decides when S5 can start)
