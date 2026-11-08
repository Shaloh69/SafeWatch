# SafeWatch — Model Training: PPE Dataset, Labeling Tool & Facial Recognition

> Merges what were three separate docs — PPE dataset sourcing, the custom labeling tool, and now
> facial recognition — into one, since the first two were always one workflow (source data → label
> it → train) and shouldn't have been split across files. Facial recognition is added as its own
> part, deliberately **not** folded into the same pipeline, because it works fundamentally
> differently — see Part C for why.

---

# Part A — PPE Dataset Sourcing & Bootstrap

## A0. Class taxonomy

Five PPE categories, each a **proper/improper** pair (matching `ppe_detector.py`'s existing
`*_proper`/`*_improper` naming convention) — ten labels total:

1. **Helmet** — `helmet_proper` / `helmet_improper`
2. **Eye shield** (face guard / safety glasses / goggles, treated as one category) —
   `eyeshield_proper` / `eyeshield_improper`
3. **Safety vest** — `vest_proper` / `vest_improper`
4. **Suit** (previously called "trousers" — this is the same full protective suit/coverall,
   evaluated for whether it's worn correctly, not a separate lower-body garment) —
   `suit_proper` / `suit_improper`
5. **Steel-toe boots** — `boots_proper` / `boots_improper`

**Code implication:** if `ppe_detector.py`, the DB schema, or dashboard copy still says
"trousers," decide whether to rename it to "suit" everywhere or keep the field name with corrected
internal meaning — pick one and apply it consistently.

**The distinction that matters for everything below:** public datasets are labeled for *presence*
(helmet vs. no helmet), not *correctness of wear*. A bootstrap model gets you detection and rough
classification for free; it will not get you the proper/improper judgment call. That comes from
human review of your own footage, via the tool in Part B.

## A1. Source datasets for the bootstrap model

**Scope note (post-A1a):** with 4 of 5 categories now covered by your own real, already-labeled
data (A1a), the sources below are needed for **helmet coverage specifically**, not a full
five-category bootstrap. Keep the table for reference — the other categories' listed classes are
no longer the priority, helmet is.

Checked directly, current as of this doc — re-search before reusing this list months from now,
Roboflow Universe entries especially get added/removed/relicensed over time:

| Dataset | Classes relevant here | Size | License |
|---|---|---|---|
| **SH17** ([GitHub](https://github.com/ahmadmughees/SH17dataset), [Kaggle](https://www.kaggle.com/datasets/mugheesahmad/sh17-dataset-for-ppe-detection), [paper](https://arxiv.org/abs/2407.04590)) | Helmet, Glasses, Face-guard, Safety-vest, Safety-suit, Medical-suit, Shoes | 8,099 images, 75,994 instances, genuinely diverse global sources | **CC BY-NC-SA 4.0 — non-commercial only.** See A4. |
| **Roboflow "PPE Dataset for Workplace Safety" (SiaBar)** ([Universe](https://universe.roboflow.com/siabar/ppe-dataset-for-workplace-safety)) | Helmet, Vest, Boots (steel-toe explicitly), Glass/Goggles, Glove | Actively growing; explicitly collected across varied environments/lighting/angles | Check current license before pulling |
| **CPPE-5** | Coverall, Face Shield, Gloves, Goggles, Mask | 1,029 images, 4,698 instances | Check current license |
| **Construction-PPE** ([Ultralytics docs](https://docs.ultralytics.com/datasets/detect/construction-ppe)) | Helmet, Vest, Boots | 1,416 images, ready in Ultralytics YOLO format | Check current license |

**Coverage gap:** none of these label the *suit* category the way SafeWatch needs it (coverall
presence exists; "coverall worn but unzipped/improper" does not). Boots and helmets are the
best-covered presence categories; eye shield is thinnest.

## A1a. Your existing dataset — confirmed inventory, and how it changes the plan

Confirmed: **321 real images (59+80+182) across three folders**, all labeled under an old
six-class taxonomy — `eyeshield`, `head`, `legs`, `person`, `steel-toe`, `torso` — with
proper/improper pairs where applicable. This is real, human-corrected footage from the actual
deployment environment, not stock photos, and it changes the shape of the plan materially.

**Confirmed rename mapping to the current taxonomy (A0):**
- `torso` → `vest` — **confirmed** by spot-check against actual images.
- `legs` → `suit`
- `steel-toe` → `boots`
- `eyeshield` → `eyeshield` (unchanged)
- `head` → **does not map to `helmet`.** This is presence only (a head is visible), never a
  judgment on whether a helmet is worn correctly. Helmet is the one category this dataset doesn't
  cover, and the one that still genuinely needs the bootstrap-then-correct workflow.
- `person` → **confirmed as just "a person is present," not a PPE class — keep it as an auxiliary
  11th class, don't drop it.** It now has two concrete jobs: the Part C tracklet/tracking work
  needs a person-level box regardless of PPE state, and the cropping feature (C1b, new below)
  needs it for the wider context crop. Not part of the ten PPE labels, but not dead weight either.

**Practical implication — this scopes the bootstrap step down significantly:** the four
already-proper/improper-labeled categories (`vest`, `suit`, `boots`, `eyeshield`) don't need a
public-dataset bootstrap round-trip at all — a direct rename-remap script feeds them straight into
fine-tuning. **SH17/the other public sources in A1 are now needed only for helmet coverage** —
scope the bootstrap training run down accordingly rather than training on the full merged
five-category set when four of the five already have better, real ground truth sitting unused.

Before finalizing the rename script:
1. Confirm the exact class-index order the 321 images' label files actually use (read from the
   files themselves, not assumed).
2. Apply the confirmed mappings above, including keeping `person` as an auxiliary class.
3. **Check for overlap with anything newly captured** — if the same physical images exist in both
   this set and a fresh capture batch, de-duplicate before any train/val split. The same image
   landing in both splits quietly inflates validation performance without meaning anything.

**Verify:** spot-check a sample of renamed labels against the original images by eye — confirm box
positions and the new class names still describe what's actually in the photo, not just that the
rename script ran without erroring. Confirm no duplicate images exist across old-dataset/
new-capture/train/val boundaries.

## A2. Bootstrap → pre-label → human-correct workflow

**Scoped to helmet only, per A1a** — the other four categories (`vest`, `suit`, `boots`,
`eyeshield`) skip straight from A1a's rename script to step 5 below; they don't need steps 1–4.

1. **Merge public helmet data** — pull the helmet class specifically from the sources in A1
   (SH17, SiaBar, etc.) rather than merging all five categories' classes — the other four
   categories already have better real ground truth from A1a.
2. **Train a bootstrap model on helmet presence** — its only job is finding and roughly detecting
   helmets, not being the production model, and not covering categories that don't need it anymore.
   **Verify:** check mAP against a held-out slice of the merged public helmet data before trusting
   it to pre-label anything.
3. **Run the bootstrap model over your own captured images** (existing frame-extraction step of
   the training pipeline) to generate draft helmet boxes.
4. **Correct via the labeling tool (Part B)** — fix wrong/missing helmet boxes, and add the
   proper/improper judgment the bootstrap model can't make. This is also where any old `head`-only
   images from A1a get their helmet-specific labeling pass — presence alone doesn't carry over.
   **Verify:** spot-check a sample of "corrected" images against raw bootstrap output — confirm
   real correction is happening, not rubber-stamping.
5. **Fine-tune the production model** on the combined set: A1a's directly-renamed `vest`/`suit`/
   `boots`/`eyeshield` data (real, already correct) plus the freshly corrected helmet data from
   step 4 — folded into the existing merge/split/train pipeline.
   **Verify:** performance on a held-out slice of *your own* footage, not the public benchmark —
   and check helmet performance specifically, since that's the one category riding entirely on the
   bootstrap-then-correct path rather than existing ground truth.
6. **Iterate** as real camera footage accumulates — pull fresh samples periodically, review
   low-confidence detections, fold back into training. Same ongoing-audit ethos as
   `SAFEWATCH_AUDIT_AND_MAINTENANCE.md`.

## A3. Where this lives in the repo

Confirm the existing training pipeline's actual folder before adding anything new — add the
dataset-merge and bootstrap-training scripts alongside what's already there, matching its
conventions.

## A4. License note

SH17 is CC BY-NC-SA 4.0: non-commercial, share-alike. Using it strictly as an internal
bootstrap-labeling aid — never redistributed, not shipped directly as the product's final
weights — is meaningfully lower-risk than training the shipped model on it directly, but
"derivative work" boundaries here aren't clear-cut, and this isn't legal advice. Lean on SH17 only
for the bootstrap helper; make sure the actual shipped model is fine-tuned predominantly on your
own labeled footage plus sources with clearer permissive licensing.

---

# Part B — The Labeling Tool

## B0. What it needs to do, in priority order

1. Open a folder of images. **If a saved annotation already exists, load it — never re-run
   inference over existing human-corrected work.** This is the one hard rule in this whole doc.
2. **If no saved annotation exists, and a model is configured:** run it over the image live, the
   moment you open it (a single-image inference call, not a batch job — a brief wait, not a
   real-time constraint), and populate draft boxes automatically.
3. **If no model is configured at all,** the image opens blank — manual labeling from scratch. The
   tool never requires a model to function, so tool-building and bootstrap-model-training can
   proceed in parallel rather than one blocking the other.
4. Show the image with boxes drawn, colored by class. Draw new boxes (click-drag), move/resize
   existing ones, delete the selected box (Delete key).
5. **Assign a class via a single keypress.**
6. Flag an image or box **uncertain** (`U`) rather than forcing a proper/improper guess on
   something genuinely ambiguous — excluded from training until reviewed again.
7. Next/previous image navigation, **autosave on every navigation** — not a manual save action you
   might forget.
8. Undo (`Ctrl+Z`) the last box action.
9. Visible progress counter and an always-on-screen keybind legend.
10. Output standard YOLO `.txt` format, class-index order matching the existing pipeline — confirm
    that order from the real pipeline files before finalizing, don't assume.

## B1. Class-to-keybind mapping

| Key | Class |
|---|---|
| `1` | `helmet_proper` |
| `2` | `helmet_improper` |
| `3` | `eyeshield_proper` |
| `4` | `eyeshield_improper` |
| `5` | `vest_proper` |
| `6` | `vest_improper` |
| `7` | `suit_proper` |
| `8` | `suit_improper` |
| `9` | `boots_proper` |
| `0` | `boots_improper` |
| `U` | mark uncertain |
| `Ctrl+Z` | undo |
| `Delete` | delete selected box |
| `←` / `→` | previous / next image (autosaves first) |

Flat single-key scheme, chosen for raw speed over hundreds of images — **config-driven** (a small
JSON/YAML mapping file), so switching to a two-key category+modifier scheme later is a config edit,
not a rebuild.

## B2. Model configuration (live auto-label)

- A config value pointing at a `.pt` weights file — starts as the Part A bootstrap model, later
  swapped for whatever fine-tuned checkpoint is current, with zero tool-code changes.
- A confidence threshold (default ~0.4–0.5) so auto-label doesn't clutter the image with
  low-confidence junk boxes.
- Loaded **once at tool startup**, not per image.
- **Manual re-run** (a distinct action from automatic first-open behavior) lets you force a fresh
  inference pass after swapping in a better checkpoint mid-session — the only case where inference
  runs on an already-annotated image, and it must warn before overwriting.
- Expect the model to only ever suggest *presence*, not proper/improper, until a later checkpoint
  is itself trained on enough corrected proper/improper data to start suggesting that too.

## B3. Tool structure and packaging

- Python + Tkinter (built-in, simplest PyInstaller packaging) unless a nicer widget set is worth
  the extra dependency weight — flag the choice.
- Single-purpose script, scope limited to B0's list.
- Lives alongside the dataset/training pipeline scripts (A3), same folder.
- **Build both:** `start.bat` for development iteration (venv + install + launch), and a
  PyInstaller `--onefile` standalone `.exe` for actual daily use once stable — no Python install
  needed on whatever machine ends up labeling.

## B4. Verify

- Open with no existing annotation, no model: opens blank, manual boxes work.
- Open with no existing annotation, model configured: draft boxes appear automatically.
- Open with an existing saved annotation: loads exactly what was saved, does **not** re-infer.
- Manual re-run on an already-annotated image: warns before overwriting, then replaces as expected.
- Kill the tool mid-session with no manual save: autosave already captured prior corrections.
- Every keybind assigns the correct class.
- Output `.txt` files are consumable by the existing pipeline scripts, not just valid in isolation.
- The packaged `.exe` runs on a machine with no Python installed.

---

# Part C — Facial Recognition: why it doesn't get the same pipeline

**This is deliberately not Part A's workflow again.** PPE detection needs custom training because
compliance gear and this specific classroom/workshop context are domain-specific — public helmet
photos aren't quite the helmets in this room. Face recognition is different: InsightFace's
pretrained models are already trained on millions of diverse identities and generalize to new
faces extremely well without retraining. What actually limits accuracy in practice is **enrollment
quality and threshold calibration**, not a missing training dataset.

## C0. What's already true about the current setup
`face_recognizer.py` extracts an embedding per enrolled student and matches new detections against
those embeddings by cosine similarity/distance — no model weights get updated in this process.
That's the correct standard approach; nothing here should change it to "train a custom face model
on our students."

## C1. What actually improves recognition accuracy

- **Multiple enrollment photos per student**, not one — different angles, lighting, with/without
  glasses, a couple of expressions. If enrollment currently only accepts a single photo, that's the
  highest-leverage improvement available: store multiple embeddings per student (or an averaged
  embedding across several), and match against the best of the pool rather than a single reference.
- **Enrollment-time quality checks** — reject blurry, poorly-lit, or heavily-occluded photos at
  enrollment rather than accepting whatever comes through.
- **Threshold calibration** — the cosine similarity threshold decides the false-accept/false-reject
  balance. Calibrate it using actual verification pairs (same-student vs. different-student
  embedding comparisons) from real enrollment data, rather than assuming a textbook default is
  right for this camera setup's specific lighting/angle conditions.
- **Model pack selection** — InsightFace ships multiple model packs trading off speed vs. accuracy
  (e.g. lighter vs. heavier variants). If accuracy is the bottleneck rather than speed, confirm the
  currently-used pack is the accuracy-oriented one, not a speed-optimized default.

## C1a. Handling non-cooperative capture (walking students, off-axis camera)

This is a distinct, well-studied problem — the research literature calls it **unconstrained** or
**template/set-based** face recognition, as opposed to the cooperative single-frontal-photo case
most face recognition demos assume. Confirmed against current sources, not guessed:

**Fix the physical installation first — it's free and it's likely the biggest single lever.**
Published installation guidance converges on concrete numbers: keep the camera's **pitch/tilt
under 15° for best results, acceptable up to 30°, and expect real degradation past 45°**; the same
rough tolerance applies to **yaw** (off-axis horizontal angle) — recognition holds up reasonably to
about 30°, degrades between 30–60°, and becomes very unreliable beyond that. "The camera is
sometimes higher and at a different angle" is very plausibly costing more accuracy than anything
in the software stack. Check and, if possible, correct the actual mounting angle/height before
tuning anything else — no amount of software fixes a face presented at 50° off-axis with no other
help.

**Track faces across frames instead of judging each frame alone.** The standard architecture here
(used across the unconstrained/surveillance face-recognition literature) is: run a lightweight
tracker — **SORT** (Simple Online and Realtime Tracking, IoU-based, cheap, no extra model needed)
is the specific algorithm most commonly used for exactly this — to group a walking student's
detections across consecutive frames into one **tracklet**, then make a single recognition decision
per tracklet instead of per frame. One good frame out of six beats gambling on whichever frame
happened to fire.

**Aggregate quality-aware, not naive-average.** Within a tracklet, don't treat every frame equally
— research on this (Neural Aggregation Network, C-FAN, PCFAN, and similar quality-aware aggregation
approaches) consistently finds that weighting frames by a quality/pose score before combining them
beats plain averaging. A practical version that doesn't require adopting a research model directly:
score each frame in the tracklet by (a) a cheap blur metric (variance-of-Laplacian) and (b) how
close to frontal the estimated head pose is (InsightFace's own landmark output already gives you
this), then either pick the single best-scoring frame for matching or average only the embeddings
above a quality floor — skip the rest rather than letting them drag the aggregate down.

**Enrollment should mirror the real capture geometry, not a clean frontal photo.** Installation
guides for this exact scenario recommend capturing **4–5 reference photos per person at specific
angles — front, down, left, right, plus one without glasses** — rather than one canonical shot.
Match the "down" angle specifically to the real camera's actual tilt, not a generic downward photo
— if the camera sits higher and more angled than typical, the enrollment photos should reflect
that same geometry, or you've mismatched the training and deployment distributions before a single
frame is processed.

**Add a confidence tier between "known" and "unknown."** For a tracklet whose best-available
frames are still borderline (off-axis, motion-blurred), don't force a binary decision — surface it
as "possible match, needs confirmation" using the same review-queue UI already built for unknown
faces (`SAFEWATCH_FUNCTIONALITY_REVAMP.md` §2.3), just relabeled. Cheaper to build than it sounds
since the UI already exists for the unknown case.

**Sample adaptively, not on a flat interval.** A brief walk-by can be entirely missed by a fixed
1–2s sampling interval (`SAFEWATCH_CAMERA_AGENT.md` §2) tuned for someone sitting in view. Consider
a short burst of faster sampling when motion/a person is first detected, dropping back to the
steady rate once the room settles — a different situation needs a different rate, not one flat
number for both.

**Give teachers a fast manual-mark path for stragglers.** With non-cooperative capture, some
students will occasionally get no clean frame at all in a session. Don't let "not detected"
silently become "marked absent" — a quick manual "mark present" option in the Teacher Portal covers
the gap the camera genuinely can't close every time.

## C1b. Cropping & thumbnails — surfacing "who is this" everywhere a detection shows up

Two crop types, generated from the same tracklet-resolution moment as C1a (whichever frame(s)
scored best for quality/pose), not from an arbitrary frame:

- **Face crop** — tight, identity-focused. This is what already gets generated for unknown-face
  clips; extend the same behavior to *known* matches too, so every attendance record has a
  consistent "last seen" thumbnail, not just unknowns.
- **Person crop** — wider, using the `person` auxiliary box (A1a) rather than the face box. Shows
  full context: what they're wearing, posture, surroundings. This is deliberately not just a bigger
  face crop — a full-body context image genuinely helps a human recognize someone a face crop alone
  doesn't (partial occlusion, motion blur on the face specifically but not the body, etc.), and it
  doubles as a compliance-context image showing the PPE state alongside identity.

**Where this needs to actually show up** (a reusable thumbnail component, not three one-off
implementations):
- **Attendance sheet / Recorded Electricals** — a "last seen" face-crop thumbnail per student,
  small, inline in the table.
- **Unknown-face review queue** ("who is this?") — both crops side by side, not just the single
  clip currently shown; the person crop is exactly what helps a teacher recognize someone from a
  poor-quality face crop alone.
- **The new "possible match, needs confirmation" tier from C1a** — same two-crop treatment, since
  it's reusing that same review UI.
- Anywhere else a detection record is referenced going forward should use this same component
  rather than a new bespoke image display — build it once as a shared piece
  (`SAFEWATCH_DESIGN_AND_HOSTING.md`'s component library is the right home for it).

**Storage implication, not a new concern but a bigger version of an existing one:** this doubles
the image footprint per detection (face crop + person crop, for both known and unknown faces now,
not just unknowns). This feeds directly into the retention policy already flagged as needing a
decision in `SAFEWATCH_AUDIT_AND_MAINTENANCE.md` §1.1a — don't re-solve it here, just note the
volume assumption going into that decision just got bigger.

## C2. What NOT to do, and why
Two independent reasons, either one sufficient on its own:
- **Unnecessary.** Pretrained embedding models already generalize well across lighting/angle/
  expression — that's the entire point of how they were trained. The marginal gain from
  fine-tuning is low compared to what enrollment-quality and threshold work already buys.
- **Real provenance and consent problems in this specific space.** Several of the large-scale face
  datasets historically used for this kind of training have been withdrawn over the years
  precisely because of consent issues around how face images were scraped and used — check current
  status carefully rather than assuming any specific dataset is still available or unproblematic
  before going anywhere near this. Combined with the fact that this system's own subjects are
  minors, there's no good reason to build or fine-tune on any dataset here — enrollment photos
  collected through the system's own normal, presumably consented process are the only face data
  this project should ever touch.

If domain adaptation is ever genuinely pursued (it's a legitimate technique in general computer
vision), it would use large general-purpose adult face datasets for the base model — never the
enrolled students' own images treated as a "training set" beyond ordinary enrollment, and never a
dataset assembled or scraped specifically for this. Given C1's levers are cheaper, lower-risk, and
address the actual bottleneck, that route shouldn't be necessary here.

## C3. Verify

- Enrollment supports multiple photos per student (or confirm it already does before assuming a
  change is needed).
- A blurry/occluded test photo is rejected at enrollment rather than silently accepted.
- Threshold calibration is based on actual verification pairs from this system's own enrollment
  data, not a hardcoded default carried over unexamined.
- No new face-image dataset (public or scraped) has been introduced anywhere in this repo as part
  of this work.
- **Camera physical tilt/yaw measured and checked against the ≤15°/≤30° guidance in C1a** before
  concluding any software fix is needed — confirm this first, since it may explain a meaningful
  share of the problem on its own.
- A walking-student test: someone walks past the actual installed camera at normal pace; confirm
  the tracklet-based decision produces a correct match (or a sensible "possible match" tier) more
  reliably than the previous per-frame approach — compare before/after on the same real walk-by,
  not just on cooperative test photos.
- Enrollment photos exist at multiple angles matching the real camera's geometry, not just a
  single frontal shot.
- **Face crop + person crop both generate correctly** for a known match, an unknown detection, and
  a "possible match" case, sourced from the tracklet's best-scoring frame, not an arbitrary one.
- The same thumbnail component actually renders in all three places (attendance sheet, unknown
  queue, possible-match tier) rather than three separately-built versions drifting apart over time.

---

# Ground rules (all parts)

- Part A/B is one pipeline — source, label, train, iterate. Part C is intentionally separate and
  should not be merged into it or treated as needing the same dataset-sourcing treatment.
- The proper/improper distinction (Part A/B) is always a human call — no shortcut around that.
- The "trousers" → "suit" naming decision (A0) needs applying consistently in code, not just here.
- Re-check dataset licenses at the point of use, not from this doc alone.
- Data-capture diversity (varied rooms/angles/lighting when taking PPE photos) is a capture-time
  discipline, not something Part B's tool can fix.
- Nothing in Part C should result in a new face-image dataset entering this repo.
- Check the camera's actual physical mounting angle (C1a) before assuming a software/algorithm fix
  is needed — it's free to check and may be a large part of the problem.
