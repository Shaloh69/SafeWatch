# CLASSES.md — Every Class in the Project (updated 2026-11-09 with the user's answers)

Pulled from the files themselves (`data.yaml`, the take-2 COCO json, `keybinds.json`,
`ppe_detector.py`). **Marked ❓ = needs your confirmation.**

## User's answers (2026-11-09)
1. **No vests.** Students wear a **coverall (suit)**. "Improper" means it isn't worn properly, e.g. the
   **top left off with the sleeves tied around the waist**.
2. **No helmets.** Only **eye shields**. The `head` class was meant **for attendance (face
   recognition)**, not PPE.
3. Agreed on writing a rulebook for "proper" (draft in §6, ❓ confirm it).

## 1. Proposed final taxonomy (8 PPE classes + 3 helpers = 11)

| # | Class | Means | The Figma UI shows it as |
|---|---|---|---|
| 0 | `eyeshield_proper` | goggles over the eyes | Eye Shield ✓ |
| 1 | `eyeshield_improper` | goggles on the forehead or neck, or missing | Eye Shield ✗ |
| 2 | `upper_ppe_proper` | coverall top worn: arms in sleeves, closed | Coverall ✓ only if 2 **and** 4 |
| 3 | `upper_ppe_improper` | sleeves tied at the waist, top open or off, no coverall top | Coverall ✗ |
| 4 | `lower_ppe_proper` | coverall legs worn | Coverall ✓ only if 2 **and** 4 |
| 5 | `lower_ppe_improper` | jeans, shorts, no coverall legs | Coverall ✗ |
| 6 | `steel_toe_proper` | safety boots | Steel Toe ✓ |
| 7 | `steel_toe_improper` | slippers, sneakers, barefoot | Steel Toe ✗ |
| 8 | `person` | the whole person (ties PPE to one student, D-16) | — |
| 9 | `face_front` | face visible, turned toward the camera | (attendance) |
| 10 | `face_back` | head visible, face not | (attendance) |

**How the face classes are used (this replaces R-13's earlier "drop it" recommendation):**
`face_front` is the region where SCRFD runs at **full resolution**: crop the box with a margin, then
SCRFD finds the 5 landmarks, aligns the face, and ArcFace identifies it. That's the
"zoom in on the face" step you asked about earlier, done properly. `face_back` says a person passed
**without** showing their face, so that walk-by can't produce attendance and isn't treated as an
Unknown either.

## 2. Where each dataset's classes map

| Your old footage (datasets 1–3) | Take-2 dataset (vid 4) | → Final |
|---|---|---|
| `eyeshield_proper` (143) | — (**0 examples**) | `eyeshield_proper` |
| `eyeshield_improper` (340) | `Eyeshield_improper` (151) | `eyeshield_improper` |
| `torso_proper` (275) | `Upper ppe_proper` (33) | `upper_ppe_proper` |
| `torso_improper` (377) | `Upper ppe_improper` (195) | `upper_ppe_improper` |
| `legs_proper` (410) | `Lower ppe_proper` (33) | `lower_ppe_proper` |
| `legs_improper` (179) | `Lower ppe_improper` (190) | `lower_ppe_improper` |
| `steel-toe_proper` (82) | `Steel toe_proper` (50) | `steel_toe_proper` |
| `steel-toe_improper` (599) | `Steel toe_improper` (305) | `steel_toe_improper` |
| `person` (662) | `person` (231) | `person` |
| `head` (652) | `Face_front` (156) / `Face_back` (71) | ❓ `head` must be split into front/back. Claude can classify the 652 head crops (a judgment task, not box drawing); you spot-check |

**Combined totals:** proper examples are scarce everywhere: eyeshield 143, upper 308, lower 443,
steel-toe 132. Improper: 491, 572, 369, 904. More footage of people **wearing the gear correctly**
is the biggest data need.

## 3. Public bootstrap set (`scripts/bootstrap/merged_bootstrap`)
`boots`, `eyeshield`, `helmet`, `suit`, `vest`, presence only. With helmet and vest dropped, it's
useful only for **pretraining** eyeshield and boots detection on Kaggle. Its `suit` can't
separate top from bottom.

## 4. Code and tools that were on the old names (**fixed in S4.2, 2026-11-10**: one list in
`server/AIserver/app/models/ppe_taxonomy.json`, checked by `scripts/check_taxonomy.mjs`)
- `ppe_detector.py` `CLASSES` and `REQUIRED_CATEGORIES`: old 10 classes, compliance uses
  eyeshield/torso/legs/steel-toe
- `scripts/bootstrap/keybinds.json`: helmet/vest/suit/boots, which is wrong now
- `docs/specs/SAFEWATCH_MODEL_TRAINING.md` A0: helmet and vest, superseded by this file

## 5. Take-2 dataset notes
100 frames, **portrait 1080×1920**, all from one clip (`DJI_20261020150829_0083`). Its
train/valid/test split is a **random split of one clip** (neighbouring frame numbers like 0444 and
0446 sit on both sides), so its validation score will look too good. Validation should use a
different clip.

## 6. ❓ Draft rulebook: confirm or correct each line
- **Eye shield proper:** goggles or face shield covering the eyes. **Improper:** pushed up on the
  forehead, hanging at the neck, held in the hand, or absent.
- **Upper PPE proper:** coverall top on, both arms in the sleeves, front closed. **Improper:** sleeves
  tied at the waist, top unzipped or open, top off, or a normal shirt.
- **Lower PPE proper:** coverall trousers. **Improper:** jeans, shorts, other trousers.
- **Steel toe proper:** safety boots. **Improper:** slippers, sneakers, sandals, barefoot.
- **Face front:** at least about half the face visible (both eyes, or one eye and the nose).
  **Face back:** head visible, face not.
- **Not visible:** if an item is out of frame or hidden, **don't label it**. The system reads that
  as UNKNOWN, not as improper.
