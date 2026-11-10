# S4 — PPE Model

**Goal:** a real model on the A0 taxonomy, deployed, with a startup check that its classes match.
Detail spec: `docs/specs/SAFEWATCH_MODEL_TRAINING.md`. S4.1 can run in parallel from S1 on.

## S4.1 — A1a rename script
- [ ] Remap datasets 1/2/3 (321 images): `torso→vest`, `legs→suit`, `steel-toe→boots`, keep
      `eyeshield`, drop `head`, keep `person` as auxiliary. RULED 2026-11-09: superseded by the
      user's answers (no vest, no helmet). The mapping is in `docs/track/CLASSES.md` §2
- [x] `scripts/kaggle/build_dataset.py`: datasets 1–3 (YOLO) + take-2 (COCO) → the CLASSES.md
      taxonomy, written outside the repo, split **by clip**. Run 1 = 8 PPE classes + `person`.
      Face classes wait for the head front/back split. Built 2026-11-09 →
      `C:/SafeWatchData/kaggle/safewatch-ppe-v1.zip` (362 train / 59 val; val = `dji_0378`)
- [x] Verify class counts against the source totals, and visually check converted labels on a
      landscape and a portrait image. 2026-11-09: all 9 class totals equal the source sums
      (143/491/308/572/443/369/132/904/893), 0 invalid label rows; `dji_0378` frame and take-2
      frame 2990 drawn and viewed, boxes aligned

## S4.2 — Taxonomy unification (D-5)
- [x] **One** class list, shared or generated, used by `ppe_detector.CLASSES`,
      `REQUIRED_CATEGORIES` (eyeshield, upper_ppe, lower_ppe, steel_toe; **no helmet**, per
      CLASSES.md), the label tool's keybinds, and dashboard copy (Figma: Coverall / Eye Shield /
      Steel Toe)
      **Done 2026-11-10:** `server/AIserver/app/models/ppe_taxonomy.json` (9 classes in model-id order + 4
      categories with label/item); read by `ppe_detector.py` and `label_tool.py`; `scripts/check_taxonomy.mjs`
      checks both dashboards' `violationLabel`, APIserver `itemOf` and `keybinds.json` (21/21; FAILs on the old keybinds)
- [x] **Startup assertion**: AIserver refuses to start when the model's `names` don't match
      `CLASSES`, and logs both lists
      **Done 2026-11-10:** bootstrap model (5 classes) → both lists logged, "Application startup failed", exit 3;
      run-1 `best.pt` → "classes match (9)", healthy

## S4.3 — Bootstrap and production training
- [ ] Ruling: resume the bootstrap run from `last.pt` (stopped at epoch 32/60, mAP50 0.735) or accept
      it as it is for pre-labelling
- [ ] Pre-label real footage, correct it by hand in the label tool, add background/negative images
      (Detection Reliability Fix 2)
- [ ] Train the production model on the A0 proper/improper taxonomy. Record per-class P/R/mAP in
      PROGRESS
- [ ] Copy it to `server/AIserver/models/ppe.pt` (gitignored); the startup assertion passes
- [ ] G8: a real `/api/frame/process` returns a `compliance_status` other than a uniform `UNKNOWN`
      on test images

## S4.3b — Train on Kaggle first (user, 2026-11-09; no local GPU)
- [x] `scripts/kaggle/train_ppe.ipynb` (code only): installs ultralytics 8.4.14 (matches the host),
      trains `yolo26m` at **`imgsz=1280`**, saves `best.pt` + `metrics.json`. Smoke-tested locally
      2026-11-09 by executing the notebook's own cells (1 epoch, yolo26n, CPU): all cells ran, val
      printed 9 classes, output/ written. The test caught and fixed a broken `\n` in the data.yaml
      cell. Bootstrap pretraining → RULED out of run 1 (helmet and vest dropped; may revisit for
      eyeshield/boots)
- [x] G11: upload the dataset as a **private** Kaggle dataset. User said yes on 2026-11-09 ("you do
      it"). Uploaded via the CLI as `shemjoshuadumpor/safewatch-ppe-v1`; Kaggle replied "Your
      private Dataset is being created", then status `ready`, with files extracted (data.yaml at
      root). Private notebook `shemjoshuadumpor/safewatch-ppe-train-v1` v1 pushed; status RUNNING
- [x] Training result (2026-11-09): run 1 COMPLETE. yolo26m @1280, batch 8, early-stopped at epoch
      104 (best epoch 64, patience 40), 1.95 h on the Kaggle GPU. Output in
      `C:/SafeWatchData/kaggle/run1/` (outside the repo). Val (59 frames, clip `dji_0378`, same room):
      mAP50 **0.903**, mAP50-95 0.507. Weakest: steel_toe_proper R 0.66 (40% missed as background),
      steel_toe_improper mAP50 0.78. Optimistic: one val clip from the training room, not the
      deployment camera
- [x] Per-class P/R/mAP50 recorded in PROGRESS (S4 table, 2026-11-09)
- [x] Download `best.pt` to `server/AIserver/models/ppe.pt` (gitignored, laptop; 2026-11-10): **after S4.2** (taxonomy
      in `ppe_detector.py` must match the 9 trained classes first)

## S4.5 — Annotating the unannotated videos (Claude-assisted)
- [ ] User answers CLASSES.md Q1–Q3. The rulebook for "proper" is written before any annotation
- [ ] Extract frames from the new videos (`scripts/exrtract_Frames/extract_frames.py`), dropping
      near-duplicates (skip frames that barely changed)
- [ ] Pre-label with the Kaggle-trained model (the label tool's auto-label)
- [ ] Claude reviews each frame: fix the **class** (proper/improper judgment), add missed objects
      with approximate boxes, delete false boxes, and mark unsure frames `uncertain`. Claude is
      reliable on *what* something is and less reliable on pixel-tight boxes around 40 px objects,
      so boxes come from the model where possible
- [ ] The user spot-checks a random 10% in the label tool. If more than about 5% need correcting,
      tighten the rulebook and re-review
- [ ] Retrain on Kaggle with the new data; compare with the previous run on the same validation clip

## S4.6 — R-27 steel-toe data for run 2 (PLAN, 2026-11-11; nothing uploaded, nothing extracted yet)
**Why.** R-27 (user, 2026-11-10): the 0081 coverall wearers wear steel-toe shoes, so the model's "improper" calls on them
are false alarms: steel-toe violation precision **0.444** (tp 4, fp 5), proper recall **1/6**. The cause is in the data:
run 1 trained on **122 `steel_toe_proper` vs 816 `steel_toe_improper` boxes (6.7 : 1)**, val has only 10 proper
(counted from `labels/` of `safewatch-ppe-v1`, 2026-11-11). Run-1 val already showed it (steel_toe_proper R 0.66). It is
a data fix, not a threshold (thresholds move only on deployment-camera calibration).

**Plan.**
1. **Test set fixed first, never trained on:** 0081 pt1 0–175 s with `labels_r27.json` (17 person-frames) stays the
   steel-toe test; add the 0084 sneaker walkers as the improper side. Before/after on the SAME frames with
   `score_labels.py --labels`.
2. **Sources:** the user said every other Drive video shows students in PPE (0075, 0076, 0079, 0081 pt2, 0082). Fetch in
   ranged pieces (the Drive per-file quota blocked whole downloads on 2026-11-10). One whole clip (not 0081) held out as
   val so val is no longer only the training room's `dji_0378`.
3. **Frames:** `extract_frames.py` with near-duplicate skip, keeping only frames where a person box's bottom edge is
   inside the frame (feet visible), from motion stretches only. Target ≈ **500 `steel_toe_proper` boxes** (≈ parity
   with improper), plus sneaker frames from non-coverall students so improper recall doesn't fall.
4. **Labels (S4.5 flow):** run-1 pre-labels → Claude reviews the footwear class against CLASSES.md §79 (safety boots =
   proper; slippers / sneakers / sandals / barefoot = improper; feet not visible = no footwear box) with R-27 as context,
   `uncertain` when the shoe isn't readable at that size → the user spot-checks a random 10% in the label tool; > 5%
   corrections = tighten the rule and re-review.
5. **Balance in training:** train-split frames containing `steel_toe_proper` repeated ×2 in `build_dataset.py` (a
   manifest flag, val untouched) if the new data alone doesn't reach ~1 : 2. The public bootstrap `boots` set stays out
   (SH17 licence, S4.4).
6. **Run 2 on Kaggle** (same notebook, yolo26m @1280), then export to OpenVINO (R-29) and re-run the 0081/0084 test.
   **Pass:** steel-toe violation precision ≥ 0.8 on 0081 with sneaker recall ≥ 0.9 on 0084, other items no worse than run 1.
7. **Where it runs (R-30):** frame extraction + pre-labelling on gk (`E:\SafeWatch`, its venv from 2026-11-11); videos and
   frames stay under `E:\SafeWatch\data` (gitignored path outside the repo checkout) and on the laptop's `D:\SafeWatchData`.

**Gates, each its own yes:** uploading `safewatch-ppe-v2` as a PRIVATE Kaggle dataset (G11); pushing/running the
notebook; copying real footage onto gk (the user's own PC, but a shared one).

## S4.4 — Licence hygiene
- [ ] Production weights are trained only on data whose licence permits it (SH17 is CC BY-NC-SA,
      bootstrap only). Record the provenance in `memory.md`
