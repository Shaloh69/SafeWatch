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
- [ ] **One** class list, shared or generated, used by `ppe_detector.CLASSES`,
      `REQUIRED_CATEGORIES` (eyeshield, upper_ppe, lower_ppe, steel_toe; **no helmet**, per
      CLASSES.md), the label tool's keybinds, and dashboard copy (Figma: Coverall / Eye Shield /
      Steel Toe)
- [ ] **Startup assertion**: AIserver refuses to start when the model's `names` don't match
      `CLASSES`, and logs both lists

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
- [ ] Training result. OPEN: run 1 in progress on the Kaggle GPU. Download `output/` with
      `kaggle kernels output shemjoshuadumpor/safewatch-ppe-train-v1 -p C:/SafeWatchData/kaggle/run1`
      when the status is `COMPLETE`
- [ ] Record per-class P/R/mAP50 for the validation clip in PROGRESS; download `best.pt` to
      `server/AIserver/models/ppe.pt` (gitignored)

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

## S4.4 — Licence hygiene
- [ ] Production weights are trained only on data whose licence permits it (SH17 is CC BY-NC-SA,
      bootstrap only). Record the provenance in `memory.md`
