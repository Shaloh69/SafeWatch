# CONTINUE-S6-SESSION-1 — Design build + UI testing of every page (next session)

The user reordered on 2026-11-09: **Kaggle first (done that session), then the design and the
testing of all UI and what's missing on each page.** S6 normally runs after S2/S3. Doing it first
is the user's call (R-24). Because S2/S3 will change what some pages show, keep every page
redoable (TRACK-RULES §5).

Paste the block below as the first message of the next session.

```
Read: CLAUDE.md · docs/PROGRESS.md · docs/track/TRACK-RULES.md (§2a, §2b, §3, §5) ·
docs/track/FIGMA-INVENTORY.md · docs/track/phases/S6-design-and-pages.md · DESIGN.md.
Open with the status line. This session = S6 (design + UI testing), reordered by the user.

First, 2 minutes on Kaggle run 1 (pushed 2026-11-09):
  cd C:/SafeWatchData/kaggle
  C:/SafeWatchData/kvenv/Scripts/kaggle.exe kernels status shemjoshuadumpor/safewatch-ppe-train-v1
If COMPLETE: kaggle kernels output shemjoshuadumpor/safewatch-ppe-train-v1 -p run1
  (relative -p: the CLI mangles C:/ paths), then paste metrics.json's per-class P/R/mAP50
  into PROGRESS and tick S4. If ERROR: read run1's log, fix scripts/kaggle/train_ppe.ipynb,
  copy it into kernel_v1/ and push again. Don't copy best.pt into AIserver yet (S4.2 first).

Before any UI edit:
1. Ask me R-18..R-22 (FIGMA-INVENTORY.md) in ONE AskUserQuestion round, with recommendations.
   They decide which pages exist (Camera vs Replays, sign-up, approvals, protection view,
   departments/EDP codes).
2. S0.3 BEFORE shots — one chance only: seed fixture data (no real students, P1), start the stack
   (start.bat), capture all 15 screens at 1440x900 dark+light (+ teacher at 390x844) into
   design/before/. Commit nothing that shows a real person.
3. Render the Figma PDFs (extract "Thesis UI.zip", PyMuPDF page 1 → PNG at 1440 wide) into
   design/figma/ (gitignored if it contains real faces — some frames use stock photos only).
4. Write the G2 table for S6 into PROGRESS.

Then per page, in this order: login → dashboard → database (detections + detail/identify) →
schedules → instructors → alerts → settings → camera/replays → teacher pages → missing pages.
For each page:
  a. List what Figma has that the page is MISSING (layout, components, states, data) — write it
     into the screen register row before building.
  b. Build with Figma's components/tokens; pages Figma lacks use Figma's style.
  c. Playwright screenshot (1440x900; teacher also 390x844), then READ the PNG and compare it to
     the Figma frame side by side. Name the specific mismatch you're looking for before looking (G8).
  d. Fix and repeat until it matches. Record passes. Only then PASS (TRACK-RULES §3).
Run both apps' twin components through the same change. G1: one unverified page at a time.
End: phase report (node tools/phase-report.mjs), PROGRESS updated, the next continuation written.
```

## What's already known (don't re-derive)
- Figma = 107 PDFs: black canvas, red (#FF3333-ish) sidebar, bold "SAFE WATCH" wordmark,
  hard-hat + magnifier logo, green / yellow / red status icons, pill buttons. Desktop 1440×1024,
  phone 412×917.
- PDF exports carry no token values. Sample colours, fonts and sizes from the PDF vector data
  (PyMuPDF `page.get_drawings()` / `get_text("dict")`) for exact values.
- Current 15 screens and their Figma mapping: FIGMA-INVENTORY.md table.
- PPE shown in the UI as **Coverall / Eye Shield / Steel Toe** (CLASSES.md).
