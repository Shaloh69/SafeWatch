# KICKOFF_PROMPT.md

Paste the block below as the first message of a fresh Claude Code session to start S0.

---

```
Read, in full, before writing any code:
  CLAUDE.md
  docs/PROGRESS.md
  docs/track/00-START-HERE.md
  docs/track/SYSTEM-ANALYSIS.md
  docs/track/ENDGOAL-AND-TRACKING.md
  docs/track/CLAUDE-CODE-PLAYBOOK.md
  docs/track/TRACK-RULES.md
  docs/track/phases/S0-discovery-and-hygiene.md

Before doing anything else, reply with the following, then stop:

1. In your own words: what SafeWatch physically is, from camera to teacher's screen. State
   exactly WHEN an attendance row is written (it is not "when a face is seen"). If you can't,
   re-read server/AIserver/app/tracklet.py and main.py before answering.
2. The end goal in one sentence, the eight phases, and why security (S2) comes before pipeline
   correctness (S3) and both come before design (S6).
3. For S-1, S-3, D-2, D-3, D-5: restate the finding and say how you would verify it on the
   running system before fixing. SYSTEM-ANALYSIS.md was written from code, not from a running
   system — at least one entry is probably wrong or overstated. Find it.
4. The privacy gate (P1) and production gate (G11): what they forbid, and why they bind harder
   here than in a typical project.
5. What testing exists today, and what that means for how far "tsc is clean" can be trusted.
6. Three things in these docs you think are wrong, missing, or you'd do differently. Be blunt.
7. Which of rulings R-1..R-8 you'd ask first and what you'd recommend for each.
8. Your S0 checklist.

Then stop and wait. Don't create files and don't start S0.

From now on EVERY response opens with the status line from docs/PROGRESS.md.
```

---

## After it replies

Points 3 and 6 carry the weight. If it agrees with every finding and finds nothing wrong, it
skimmed, so re-run the session. Then give it `phases/S0-discovery-and-hygiene.md`. One phase per
session, `/clear` between phases, PROGRESS updated before each break, and every session ends with
*"Which parts of this did you actually run, and what are you unsure about?"*
