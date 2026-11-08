"""
SafeWatch — build the Kaggle training dataset (S4.1, docs/track/CLASSES.md).

Merges the real-footage datasets into ONE YOLO dataset on the final taxonomy:
  - scripts/dataset/{1,2,3}   Roboflow YOLO export, old 10-class names (dji_0378/0379/0380)
  - the take-2 COCO zip       Roboflow COCO export (DJI_20261020150829_0083), new names

Run 1 trains the 8 PPE classes + `person`. The face classes (face_front/face_back) are left out
until the old `head` boxes are split into front/back: training with them now would teach the
model that every un-split head in datasets 1-3 is background. Faces are still found at runtime
by SCRFD (96% on take-2, docs/track/SYSTEM-ANALYSIS.md §4e).

Validation is split BY CLIP, never by random frame. Neighbouring frames are near-duplicates, so
a random split leaks them into validation and inflates every score (SYSTEM-ANALYSIS §4d).

Output goes OUTSIDE the repo (real students, public repo, CLAUDE.md P1). Inputs are never
modified.

  python scripts/kaggle/build_dataset.py --take2-zip "<path to take-2 .coco.zip>" \
      --out C:/SafeWatchData/kaggle/safewatch-ppe-v1
"""

import argparse
import collections
import json
import re
import shutil
import zipfile
from pathlib import Path

# Final taxonomy, run 1. Order = class index. Must match ppe_detector.CLASSES once S4.2 lands.
CLASSES = [
    "eyeshield_proper",
    "eyeshield_improper",
    "upper_ppe_proper",
    "upper_ppe_improper",
    "lower_ppe_proper",
    "lower_ppe_improper",
    "steel_toe_proper",
    "steel_toe_improper",
    "person",
]
INDEX = {name: i for i, name in enumerate(CLASSES)}

# Source class name -> final name, or None to leave out of run 1.
OLD_MAP = {
    "eyeshield_proper": "eyeshield_proper",
    "eyeshield_improper": "eyeshield_improper",
    "torso_proper": "upper_ppe_proper",
    "torso_improper": "upper_ppe_improper",
    "legs_proper": "lower_ppe_proper",
    "legs_improper": "lower_ppe_improper",
    "steel-toe_proper": "steel_toe_proper",
    "steel-toe_improper": "steel_toe_improper",
    "person": "person",
    "head": None,  # needs the front/back split first (CLASSES.md §2)
}
TAKE2_MAP = {
    "Eyeshield_proper": "eyeshield_proper",
    "Eyeshield_improper": "eyeshield_improper",
    "Upper ppe_proper": "upper_ppe_proper",
    "Upper ppe_improper": "upper_ppe_improper",
    "Lower ppe_proper": "lower_ppe_proper",
    "Lower ppe_improper": "lower_ppe_improper",
    "Steel toe_proper": "steel_toe_proper",
    "Steel toe_improper": "steel_toe_improper",
    "person": "person",
    "Face_front": None,
    "Face_back": None,
}

REPO = Path(__file__).resolve().parents[2]
OLD_DATASETS = {  # dataset folder -> clip id, read from each folder's README
    "1": "dji_0378",
    "2": "dji_0379",
    "3": "dji_0380",
}
# Validation = dji_0378 only: the smallest clip that still holds every class. Take-2's two moments
# (frames ~0430-0590 and ~2990-3040) are both kept for training. Its part a has NO proper examples
# and part b has all of them, so holding out either half would starve training of correctly-worn
# gear, already the scarcest data (CLASSES.md §2). Small validation = noisy metrics; revisit once
# more clips are annotated (S4.5).
VAL_CLIPS = {"dji_0378"}
TAKE2_SPLIT_FRAME = 2000  # still tags the two halves in the manifest


def take2_clip(file_name: str) -> str:
    frame = int(re.search(r"_MP4-(\d+)_", file_name).group(1))
    return "take2_0083_b" if frame >= TAKE2_SPLIT_FRAME else "take2_0083_a"


def read_names(data_yaml: Path) -> list[str]:
    line = next(l for l in data_yaml.read_text().splitlines() if l.startswith("names:"))
    return [n.strip().strip("'\"") for n in line.split("[", 1)[1].rsplit("]", 1)[0].split(",")]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--take2-zip", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    args = ap.parse_args()

    out = args.out.resolve()
    if REPO in out.parents or out == REPO:
        raise SystemExit("Refusing to write inside the repo (it is public, CLAUDE.md P1).")
    if out.exists():
        shutil.rmtree(out)
    for split in ("train", "val"):
        (out / "images" / split).mkdir(parents=True)
        (out / "labels" / split).mkdir(parents=True)

    counts = {s: collections.Counter() for s in ("train", "val")}
    images = collections.Counter()
    manifest = []
    skipped = collections.Counter()

    def write(split, clip, stem, image_bytes, ext, lines, source):
        name = f"{clip}__{stem}"
        (out / "images" / split / f"{name}{ext}").write_bytes(image_bytes)
        (out / "labels" / split / f"{name}.txt").write_text("\n".join(lines) + ("\n" if lines else ""))
        images[split] += 1
        manifest.append({"file": f"{name}{ext}", "split": split, "clip": clip, "source": source})

    # ── datasets 1-3 (YOLO, normalised already) ────────────────────────────────
    for folder, clip in OLD_DATASETS.items():
        root = REPO / "scripts" / "dataset" / folder
        names = read_names(root / "data.yaml")
        split = "val" if clip in VAL_CLIPS else "train"
        img_dir, lbl_dir = root / "train" / "images", root / "train" / "labels"
        for img in sorted(img_dir.iterdir()):
            lines = []
            lbl = lbl_dir / f"{img.stem}.txt"
            for row in (lbl.read_text().splitlines() if lbl.exists() else []):
                parts = row.split()
                if len(parts) != 5:
                    skipped["non-box row"] += 1
                    continue
                final = OLD_MAP[names[int(parts[0])]]
                if final is None:
                    skipped[names[int(parts[0])]] += 1
                    continue
                lines.append(f"{INDEX[final]} {' '.join(parts[1:])}")
                counts[split][final] += 1
            write(split, clip, img.stem, img.read_bytes(), img.suffix, lines, f"dataset/{folder}")

    # ── take-2 (COCO, pixel xywh -> normalised centre xywh) ───────────────────
    with zipfile.ZipFile(args.take2_zip) as z:
        for js_name in [n for n in z.namelist() if n.endswith("_annotations.coco.json")]:
            prefix = js_name.rsplit("/", 1)[0] + "/"
            coco = json.loads(z.read(js_name))
            cats = {c["id"]: c["name"] for c in coco["categories"]}
            anns = collections.defaultdict(list)
            for a in coco["annotations"]:
                anns[a["image_id"]].append(a)
            for im in coco["images"]:
                W, H = im["width"], im["height"]
                clip = take2_clip(im["file_name"])
                split = "val" if clip in VAL_CLIPS else "train"
                lines = []
                for a in anns[im["id"]]:
                    src = cats[a["category_id"]]
                    if src not in TAKE2_MAP:
                        skipped[f"take2:{src}"] += 1
                        continue
                    final = TAKE2_MAP[src]
                    if final is None:
                        skipped[src] += 1
                        continue
                    x, y, w, h = a["bbox"]
                    x, y = max(0.0, x), max(0.0, y)
                    w, h = min(w, W - x), min(h, H - y)
                    if w <= 1 or h <= 1:
                        skipped["degenerate box"] += 1
                        continue
                    lines.append(f"{INDEX[final]} {(x + w / 2) / W:.6f} {(y + h / 2) / H:.6f} {w / W:.6f} {h / H:.6f}")
                    counts[split][final] += 1
                stem = Path(im["file_name"]).stem
                write(split, clip, stem, z.read(prefix + im["file_name"]), Path(im["file_name"]).suffix, lines, "take2")

    (out / "data.yaml").write_text(
        "# SafeWatch PPE run 1 — built by scripts/kaggle/build_dataset.py. Paths are set by the notebook.\n"
        "path: .\ntrain: images/train\nval: images/val\n"
        f"nc: {len(CLASSES)}\nnames: {json.dumps(CLASSES)}\n"
    )
    summary = {
        "classes": CLASSES,
        "val_clips": sorted(VAL_CLIPS),
        "images": dict(images),
        "boxes": {s: dict(counts[s]) for s in counts},
        "left_out": dict(skipped),
        "files": manifest,
    }
    (out / "manifest.json").write_text(json.dumps(summary, indent=1))

    print(f"Wrote {out}")
    print(f"  images: {dict(images)}")
    for name in CLASSES:
        print(f"  {name:22s} train {counts['train'][name]:5d}   val {counts['val'][name]:5d}")
    print(f"  left out: {dict(skipped)}")
    zip_path = shutil.make_archive(str(out), "zip", root_dir=out)
    print(f"  zip: {zip_path}")


if __name__ == "__main__":
    main()
