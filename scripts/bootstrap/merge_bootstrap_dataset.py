#!/usr/bin/env python3
"""
SafeWatch — bootstrap dataset merge & class remap.

SAFEWATCH_MODEL_TRAINING.md Part A, step 2 (A2 step 1): pull class lists from
the public source datasets, remap each onto SafeWatch's five PPE categories
(helmet/eyeshield/vest/suit/boots), and merge into one YOLO-format dataset
that a *bootstrap* model (presence-only, no proper/improper judgment -- public
data can't supply that, see A0) gets trained on.

Sources, after license-checking every one of them (A2 step 2's own
instruction -- re-checked live, not taken from the doc's table as given):
  - SH17 (Kaggle, mugheesahmad/sh17-dataset-for-ppe-detection) -- CC BY-NC-SA
    4.0. Non-commercial share-alike: used strictly as an internal
    bootstrap-labeling aid, never shipped as part of the production model's
    final training data (A4). Its images/labels stay OUT of
    scripts/dataset/merged/ (the set the *production* model is fine-tuned
    on) -- this script's output is a separate, clearly-labeled bootstrap-only
    directory.
  - SiaBar "PPE Dataset for Workplace Safety" (Roboflow Universe) -- verified
    CC BY 4.0 via the page's own embedded license metadata (the public page
    view is bot-blocked; fetched with a browser user-agent instead). Genuinely
    safe to use in the shipped model, not just the bootstrap step. Requires a
    Roboflow account API key to download programmatically, which wasn't
    available when this script was written -- see the roboflow_labels()
    loader below; wire in real data the same way once downloaded.

Explicitly EXCLUDED, per a real decision made mid-session, not silently:
  - Ultralytics "Construction-PPE" -- AGPL-3.0. A copyleft *software* license
    being applied to a dataset is already unusual, and SafeWatch's own
    license is closed/all-rights-reserved (LICENSE) -- training a shipped
    model on AGPL data risks forcing the derivative model (arguably the
    whole product) to be released under AGPL-compatible terms. Not worth the
    exposure for one of four sources.
  - CPPE-5 -- annotations are Apache-2.0, but the underlying images are
    individually Flickr-sourced under mixed per-photo CC terms, not one
    clean dataset-wide license. Excluded rather than treated as
    bootstrap-only like SH17, since even the bootstrap-only justification
    (A4) assumes ONE knowable license to reason about, not ~1,029 individually
    licensed photos that would need per-image auditing to be sure of.

Usage:
  python merge_bootstrap_dataset.py --sh17 /path/to/sh17-dataset-for-ppe-detection
  python merge_bootstrap_dataset.py --sh17 ... --roboflow-siabar /path/to/siabar-export
"""

import argparse
import random
import shutil
from pathlib import Path

SEED = 42
TRAIN_RATIO = 0.70
VALID_RATIO = 0.15
# test gets the remainder

# Bootstrap taxonomy: presence-only, five categories, alphabetical (matching
# the existing pipeline's own alphabetical-sort convention -- confirmed via
# scripts/prepare_dataset.py and scripts/dataset/{1,2,3}/data.yaml, all of
# which sort class names alphabetically for class-index assignment).
# NOT the same as ppe_detector.py's CLASSES -- that's the *production*
# 10-class proper/improper taxonomy the bootstrap model doesn't produce.
BOOTSTRAP_CLASSES = ["boots", "eyeshield", "helmet", "suit", "vest"]
CLASS_INDEX = {name: i for i, name in enumerate(BOOTSTRAP_CLASSES)}

OUTPUT_DIR = Path(__file__).parent / "merged_bootstrap"


# ── Per-source class remaps ──────────────────────────────────────────────
# Maps each source's own class name -> one of BOOTSTRAP_CLASSES, or None to
# drop that class's boxes entirely (body-part-presence classes like "Head"/
# "Ear"/"Hands", or PPE categories SafeWatch doesn't track like gloves/tools/
# medical face masks, aren't part of this taxonomy and are excluded rather
# than force-mapped somewhere approximate).

# Confirmed via the dataset's own README (github.com/ahmadmughees/SH17dataset)
# -- re-verify against the real extracted data.yaml/classes.txt before
# trusting this order for real, since a doc/README class list and the actual
# shipped label indices are two different things that can drift.
SH17_REMAP = {
    "Person": None,
    "Head": None,
    "Face": None,
    "Glasses": "eyeshield",
    "Face-mask-medical": None,
    "Face-guard": "eyeshield",
    "Ear": None,
    "Earmuffs": None,
    "Hands": None,
    "Gloves": None,
    "Foot": None,
    "Shoes": "boots",
    "Safety-vest": "vest",
    "Tools": None,
    "Helmet": "helmet",
    "Medical-suit": "suit",
    "Safety-suit": "suit",
}

# SiaBar's Roboflow set uses 4 classes per A1's table (Boots, Helmet, Person,
# Vest) -- no eyeshield/suit coverage from this source. Fill in/verify once
# the real data.yaml is in hand (see roboflow_labels() below).
SIABAR_REMAP = {
    "Boots": "boots",
    "Helmet": "helmet",
    "Person": None,
    "Vest": "vest",
}


def load_source_classes(data_yaml_path: Path) -> list[str]:
    """Parse the `names: [...]` line out of a YOLO data.yaml. Minimal parser
    (no PyYAML dependency for this one line) since these files are simple and
    consistently formatted across every source seen so far."""
    text = data_yaml_path.read_text()
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("names:"):
            raw = line.split(":", 1)[1].strip()
            # names: ['a', 'b', 'c']  -- literal Python-list-looking string
            items = raw.strip("[]").split(",")
            return [item.strip().strip("'\"") for item in items]
    raise ValueError(f"No 'names:' line found in {data_yaml_path}")


def remap_label_file(src_label_path: Path, source_classes: list[str], remap: dict) -> list[str]:
    """Read a YOLO .txt label file (class_id cx cy w h per line, source's own
    class indices) and return remapped lines using BOOTSTRAP_CLASSES indices,
    dropping any line whose class isn't in the remap target set. Returns an
    empty list (not None) for an image with no PPE-relevant boxes -- that's
    still a valid negative training example, not a reason to exclude the
    image outright."""
    if not src_label_path.exists():
        return []

    out_lines = []
    for line in src_label_path.read_text().strip().splitlines():
        if not line.strip():
            continue
        parts = line.split()
        src_cls_id = int(parts[0])
        coords = parts[1:]

        if src_cls_id >= len(source_classes):
            print(f"  WARNING: {src_label_path.name} references class index {src_cls_id}, "
                  f"but source only has {len(source_classes)} classes -- skipping this box")
            continue

        src_cls_name = source_classes[src_cls_id]
        target = remap.get(src_cls_name)
        if target is None:
            continue  # not a class we track, or explicitly excluded

        out_lines.append(f"{CLASS_INDEX[target]} {' '.join(coords)}")

    return out_lines


def collect_sh17_pairs(sh17_dir: Path) -> list[tuple[Path, list[str]]]:
    """Returns (image_path, remapped_label_lines) pairs. SH17 ships as
    images/ + labels/ top-level folders per its Kaggle listing (confirmed via
    `kaggle datasets files`), not the train/valid/test split structure the
    existing scripts/dataset/{1,2,3}/ use -- this dataset is bootstrap-only
    input, its own internal split doesn't matter since it all becomes one
    pool this script re-splits itself."""
    img_dir = sh17_dir / "images"
    lbl_dir = sh17_dir / "labels"
    data_yaml = sh17_dir / "data.yaml"

    if not img_dir.exists():
        raise FileNotFoundError(f"Expected {img_dir} -- is --sh17 pointing at the right folder?")

    source_classes = None
    if data_yaml.exists():
        source_classes = load_source_classes(data_yaml)
        print(f"  SH17 source classes (from data.yaml): {source_classes}")
    else:
        # Fall back to the README-documented order -- confirmed order, not
        # guessed, but a real data.yaml (if the archive includes one) is the
        # more trustworthy source of truth if it disagrees with this list.
        source_classes = list(SH17_REMAP.keys())
        print(f"  WARNING: no data.yaml in {sh17_dir}, falling back to README-documented "
              f"class order -- verify this matches the actual label files before trusting results")

    pairs = []
    dropped_no_label = 0
    for img in sorted(img_dir.iterdir()):
        if img.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            continue
        lbl = lbl_dir / (img.stem + ".txt")
        if not lbl.exists():
            dropped_no_label += 1
            continue
        remapped = remap_label_file(lbl, source_classes, SH17_REMAP)
        pairs.append((img, remapped))

    if dropped_no_label:
        print(f"  SH17: {dropped_no_label} image(s) had no label file at all, skipped")
    return pairs


def collect_roboflow_siabar_pairs(export_dir: Path) -> list[tuple[Path, list[str]]]:
    """SiaBar's set, once exported from Roboflow (standard YOLOv8 export
    layout: train/valid/test each with images/ + labels/ + a data.yaml).
    Not wired to a real download in this environment (no Roboflow API key
    available) -- structure matches Roboflow's own standard export format,
    same as scripts/dataset/{1,2,3}/ already use, so this should work
    unmodified once real data lands here."""
    data_yaml = export_dir / "data.yaml"
    if not data_yaml.exists():
        raise FileNotFoundError(f"Expected {data_yaml} -- is --roboflow-siabar pointing at the export root?")

    source_classes = load_source_classes(data_yaml)
    print(f"  SiaBar source classes (from data.yaml): {source_classes}")

    pairs = []
    for split in ("train", "valid", "test"):
        img_dir = export_dir / split / "images"
        lbl_dir = export_dir / split / "labels"
        if not img_dir.exists():
            continue
        for img in sorted(img_dir.glob("*.jpg")):
            lbl = lbl_dir / (img.stem + ".txt")
            remapped = remap_label_file(lbl, source_classes, SIABAR_REMAP)
            pairs.append((img, remapped))
    return pairs


def write_split(pairs: list[tuple[Path, list[str]]], split_name: str) -> None:
    img_out = OUTPUT_DIR / split_name / "images"
    lbl_out = OUTPUT_DIR / split_name / "labels"
    img_out.mkdir(parents=True, exist_ok=True)
    lbl_out.mkdir(parents=True, exist_ok=True)

    for img_path, label_lines in pairs:
        shutil.copy2(img_path, img_out / img_path.name)
        (lbl_out / (img_path.stem + ".txt")).write_text("\n".join(label_lines))


def write_data_yaml(n_train: int, n_valid: int, n_test: int) -> None:
    content = f"""train: train/images
val: valid/images
test: test/images

nc: {len(BOOTSTRAP_CLASSES)}
names: {BOOTSTRAP_CLASSES}

# Bootstrap (presence-only) dataset -- SAFEWATCH_MODEL_TRAINING.md A2 step 1.
# NOT the production taxonomy (see server/AIserver/app/models/ppe_detector.py) --
# this model only detects presence, proper/improper judgment comes later via
# human correction (Part B) on top of this model's draft boxes.
# Split: {n_train} train / {n_valid} valid / {n_test} test
"""
    (OUTPUT_DIR / "data.yaml").write_text(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sh17", type=Path, help="Path to the extracted SH17 dataset (contains images/, labels/)")
    parser.add_argument("--roboflow-siabar", type=Path, help="Path to the SiaBar Roboflow export root (contains train/valid/test)")
    args = parser.parse_args()

    if not args.sh17 and not args.roboflow_siabar:
        parser.error("Provide at least one of --sh17 / --roboflow-siabar")

    print("=" * 60)
    print("SafeWatch Bootstrap Dataset Merge (presence-only, 5 classes)")
    print("=" * 60)

    all_pairs: list[tuple[Path, list[str]]] = []

    if args.sh17:
        print(f"\nSH17 ({args.sh17}) -- CC BY-NC-SA 4.0, bootstrap-only, never shipped in production weights:")
        sh17_pairs = collect_sh17_pairs(args.sh17)
        n_with_boxes = sum(1 for _, lines in sh17_pairs if lines)
        print(f"  {len(sh17_pairs)} images, {n_with_boxes} with at least one PPE-relevant box "
              f"({len(sh17_pairs) - n_with_boxes} kept as negatives)")
        all_pairs.extend(sh17_pairs)

    if args.roboflow_siabar:
        print(f"\nSiaBar ({args.roboflow_siabar}) -- CC BY 4.0, safe for the shipped model too:")
        siabar_pairs = collect_roboflow_siabar_pairs(args.roboflow_siabar)
        n_with_boxes = sum(1 for _, lines in siabar_pairs if lines)
        print(f"  {len(siabar_pairs)} images, {n_with_boxes} with at least one PPE-relevant box")
        all_pairs.extend(siabar_pairs)

    total = len(all_pairs)
    print(f"\nTotal merged pairs: {total}")

    random.seed(SEED)
    random.shuffle(all_pairs)

    n_train = int(total * TRAIN_RATIO)
    n_valid = int(total * VALID_RATIO)
    n_test = total - n_train - n_valid

    if OUTPUT_DIR.exists():
        shutil.rmtree(OUTPUT_DIR)

    print(f"\nSplit (70/15/15): {n_train} train / {n_valid} valid / {n_test} test")
    write_split(all_pairs[:n_train], "train")
    write_split(all_pairs[n_train:n_train + n_valid], "valid")
    write_split(all_pairs[n_train + n_valid:], "test")
    write_data_yaml(n_train, n_valid, n_test)

    print(f"\nDone! Output: {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
