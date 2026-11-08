# SafeWatch — Detection Reliability: False Positives & False Negatives

> New chapter, separate from the other companion docs on purpose — this addresses a cross-cutting
> problem (a "person" detected when no one's there; a PPE violation flagged that isn't real; the
> reverse — a real person or real violation missed) that touches the PPE detector, the person/
> attendance pipeline, and the face-tracklet work in `SAFEWATCH_MODEL_TRAINING.md` Part C all at
> once, rather than belonging to any one of them.

---

## 0. Two different problems, confirmed by current research, not assumed

**False positive** — the system detects something that isn't actually there (a person when the
room's empty; a PPE violation on someone who's actually compliant; a phantom "helmet" on a coat
hook). **False negative** — the system misses something that's genuinely there. These need
different fixes and trade off against each other (turning one down tends to turn the other up), so
"reduce false detections" isn't one lever — it's several, applied deliberately rather than by
raising a threshold and hoping.

The single most consequential finding, confirmed across multiple current sources on video
surveillance detection specifically: **treating a single frame's detection as a real event is the
root cause of most false positives in exactly this kind of system.** One study on video-based
alarm systems found per-frame false-alarm rates dropping from 52% to 4% — and a separate one from
19.4% to 8.9% — purely by requiring a detection to persist across multiple consecutive frames
before treating it as a confirmed event, rather than reacting to any single frame. This is worth
leading with because SafeWatch already has most of the machinery this needs, built for a different
reason (Part C's SORT tracklet work) — it just isn't being applied to *presence* and *PPE
violations* yet, only to *identity matching*.

---

## 1. Fix 1 — Multi-frame confirmation, extended beyond face-matching

Part C's tracklet mechanism was built to resolve *identity* across a walking student's frames. The
same tracker (already tracking IoU-associated detections frame to frame) should also gate two
other things that currently react to single frames:

- **Person-presence detection.** Don't treat "a person is here" as real until a tracklet has
  persisted for N consecutive frames (a config value, not hardcoded — start around 2–3 frames and
  tune against real footage). A single-frame flicker — a shadow, a reflection, a shirt on a chair
  catching the light — shouldn't trigger anything downstream.
- **PPE violation flagging.** Don't mark `NON_COMPLIANT` off one odd frame — require the violation
  to hold across multiple frames of the same person's tracklet before it's logged or surfaced.
  A single frame where someone's helmet strap is mid-adjustment isn't the same as genuinely not
  wearing one.

This is the highest-leverage single change available — it reuses infrastructure that already
exists rather than requiring a new model or a bigger dataset, and the research above suggests it's
often responsible for the majority of the improvement in systems like this.

**Verify:** measure the false-positive rate specifically — on a held-out set of real footage where
you know nothing is actually there (empty-room clips from the real deployment camera, not stock
footage) — before and after this change. Track this number on its own, not folded into overall
mAP, since mAP conflates false positives and false negatives into one score that can look fine
while one of the two is actually bad.

---

## 2. Fix 2 — Background/negative images in training data

Confirmed from current YOLO training guidance: models trained with too few images of "nothing" in
them systematically produce more false positives, because the model never learned what the absence
of an object looks like. Ultralytics' own guidance suggests at least **10% of a training set be
background/negative images** (no labeled objects at all, empty annotation file) — and cases with
persistent false-positive problems have needed far more (one documented case reduced false
positives by over 80% going from 10% to 60% background images).

**For SafeWatch specifically:** when building the PPE training set (`SAFEWATCH_MODEL_TRAINING.md`
A2), deliberately include empty-scene frames — the room with no one in it, at different times of
day — pulled from the *same real camera*, not generic stock empty-room photos. Domain shift matters
here specifically: a background image from a different room/lighting than the real deployment
teaches the model less about what *this* room's "nothing" looks like.

**Verify:** confirm the training set's background-image percentage explicitly (don't assume it's
adequate) and report it alongside other dataset stats.

---

## 3. Fix 3 — Confidence threshold calibration, per class

The default YOLO inference confidence threshold (commonly 0.25) is tuned for benchmark scores, not
for a specific deployment's tolerance for false positives. Raising it is often the fastest available
fix for a model that's confidently wrong about background clutter — at a real cost to recall, which
is why this needs to be a deliberate, measured choice per class rather than one global guess:

- Calibrate per PPE class using real validation data from the actual deployment camera, the same
  discipline already required for the face-recognition similarity threshold (Part C, C1).
- Classes that are visually distinctive (e.g. a bright safety vest) can likely tolerate a lower
  threshold than classes that resemble background clutter more easily (e.g. a helmet against a
  cluttered workshop background).

**Verify:** for each class, report the false-positive/false-negative trade-off at the chosen
threshold against real held-out footage — not just a single global number picked once and left
alone.

---

## 4. Fix 4 — Hard negative mining (the ongoing loop, not a one-time fix)

Confirmed as a long-standing, still-current technique across object and face detection literature:
after a model is trained, run it over real footage, specifically collect the false positives it
produces (especially *recurring* ones — the same chair, the same shadow pattern, the same coat
hook that keeps getting flagged), label those regions explicitly as negatives, and retrain. This
targets the model's actual, specific mistakes rather than throwing more generic data at it.

**Build this into the existing tools rather than as a separate process:**
- In the labeling tool (`SAFEWATCH_MODEL_TRAINING.md` Part B), add an explicit **"false
  positive"** action distinct from simply deleting a wrong box — deleting silently discards the
  information that *this specific thing, in this specific spot, was wrongly flagged*; marking it
  explicitly preserves that as a hard negative for the next training round.
- Fold harvested hard negatives into A2's existing "Iterate" step (step 6) — this is the same
  ongoing loop already described there, just with a specific, named technique for what to look for
  during each pass rather than a vague "review low-confidence detections."

**Verify:** after a hard-negative retraining pass, confirm the *specific* previously-recurring
false positive is actually gone on the same footage that originally caught it — not just that
overall metrics improved, which could mean a different, unrelated change helped instead.

---

## 5. Verify (all fixes, together)

- False-positive rate and false-negative rate tracked as two separate numbers against real
  held-out footage from the actual deployment camera — never collapse them into a single "accuracy"
  figure.
- The temporal-confirmation change (Fix 1) measured specifically on empty-room footage, since
  that's the exact scenario it's meant to fix.
- Background-image percentage in the training set reported explicitly (Fix 2).
- Per-class threshold choices documented with the trade-off they were chosen at (Fix 3).
- A previously-recurring false positive confirmed gone after a hard-negative pass, on the same
  footage that surfaced it (Fix 4).

---

## 6. Ground rules

- Multi-frame confirmation (Fix 1) is the priority — it reuses infrastructure that already exists
  and research suggests it's usually the largest single improvement available.
- False positives and false negatives trade off against each other — don't tune one without
  checking what happened to the other.
- Hard negative mining (Fix 4) is a recurring practice, not a one-time task — fold it into the same
  ongoing-iteration cadence already established in `SAFEWATCH_AUDIT_AND_MAINTENANCE.md` and
  `SAFEWATCH_MODEL_TRAINING.md` A2 step 6, rather than treating it as done after one pass.
- Always measure against real footage from the actual deployment camera — a public benchmark
  dataset can't tell you whether *this* camera's specific false positives are fixed.
