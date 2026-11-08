# REPO-HYGIENE.md — Folder Management and Predated Documentation

## Rules

1. **Archive, never delete.** A superseded doc moves to `docs/predated/` in the **same commit** as
   its replacement lands, with a banner at the top of the file:
   `> **SUPERSEDED, <date>.** Reflects the system as of <date>. Replaced by <link>. Known stale: <what>.`
   A reader who arrives by search or direct link never sees the folder name, so the banner has to be
   in the file.
2. **Every file in `docs/predated/` gets a row in `docs/predated/README.md`**: what it was, the date
   it reflects, what replaced it, and what in it is still true.
3. **Partially stale docs get bannered in place**, naming exactly which sections to distrust, when
   the rest is still current. `SETUP.md` is the example: its Render sections are stale, its local
   setup isn't.
4. **When you move a file, fix inbound links.** Code comments cite spec docs by bare filename
   (`SAFEWATCH_MODEL_TRAINING.md C1a`). Keep spec filenames stable so those citations still grep.
5. **Never bake a live hostname, IP or credential into a doc.** Point at where the current value is
   recorded (`.env`, `cloudflare/config.yml`) instead.
6. **Hardware and model facts come from the source, never from memory.** That means class lists from
   `ppe_detector.py` and the model's own `names`, camera settings from the agent's `.env`, and
   intervals from `capture_agent.py`. The README claiming helmet detection when the code had none
   (D-5) is exactly the failure this rule prevents.
7. **Continuity files have a size budget** (`CLAUDE.md` size rule). Rotate PROGRESS session entries
   into `docs/progress-log/YYYY-MM.md`.

## What was done on 2026-10-19 (track setup)

- `SAFEWATCH_{AUDIT_AND_MAINTENANCE,CAMERA_AGENT,DESIGN_AND_HOSTING,DETECTION_RELIABILITY,FUNCTIONALITY_REVAMP}.md`
  were moved from the root to `docs/specs/` unchanged. They are current detail specs, not archived.
- `SAFEWATCH_MODEL_TRAINING (1).md` became `docs/specs/SAFEWATCH_MODEL_TRAINING.md`. The rename
  matches the name the code comments already cite.
- `SAFEWATCH_CONTINUATION.md` moved to `docs/predated/`, bannered. It is superseded by
  `docs/PROGRESS.md`.

## Still to check (S0.4)

- [ ] `README.md`: the helmet claim (D-5), "custom-trained YOLO26m" (no deployed model). Correct the
      wording to match the code
- [ ] `SETUP.md` §1C, §4: Render hosting. Banner in place, pointing at `DEPLOYMENT.md`
- [ ] `Documentation.md` §4.1, §7: predates the tracklet and reliability passes. Update or banner
- [ ] `AUDIT_LOG.md`: append the 2026-10-19 analysis as an audit entry pointing at
      `SYSTEM-ANALYSIS.md`
- [ ] Grep for links to the moved root files and fix any path-style links
