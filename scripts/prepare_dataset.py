#!/usr/bin/env python3
"""
Merge 3 Roboflow dataset versions into one and split into train/valid/test.
Split ratio: 70% train / 15% valid / 15% test
Output: scripts/dataset/merged/
"""

import os
import shutil
import random
from pathlib import Path

SEED = 42
TRAIN_RATIO = 0.70
VALID_RATIO = 0.15
# test gets the remainder

DATASET_DIR = Path(__file__).parent / "dataset"
SOURCE_VERSIONS = ["1", "2", "3"]
OUTPUT_DIR = DATASET_DIR / "merged"

CLASSES = [
    "eyeshield_improper",
    "eyeshield_proper",
    "head",
    "legs_improper",
    "legs_proper",
    "person",
    "steel-toe_improper",
    "steel-toe_proper",
    "torso_improper",
    "torso_proper",
]


def collect_all_pairs() -> list[tuple[Path, Path]]:
    """Return (image_path, label_path) pairs from all 3 dataset versions."""
    pairs = []
    for version in SOURCE_VERSIONS:
        img_dir = DATASET_DIR / version / "train" / "images"
        lbl_dir = DATASET_DIR / version / "train" / "labels"
        for img in sorted(img_dir.glob("*.jpg")):
            lbl = lbl_dir / (img.stem + ".txt")
            if lbl.exists():
                pairs.append((img, lbl))
            else:
                print(f"  WARNING: no label for {img.name}, skipping")
    return pairs


def copy_pairs(pairs: list[tuple[Path, Path]], split_name: str):
    img_out = OUTPUT_DIR / split_name / "images"
    lbl_out = OUTPUT_DIR / split_name / "labels"
    img_out.mkdir(parents=True, exist_ok=True)
    lbl_out.mkdir(parents=True, exist_ok=True)
    for img, lbl in pairs:
        shutil.copy2(img, img_out / img.name)
        shutil.copy2(lbl, lbl_out / lbl.name)


def write_data_yaml(n_train: int, n_valid: int, n_test: int):
    yaml_path = OUTPUT_DIR / "data.yaml"
    content = f"""train: train/images
val: valid/images
test: test/images

nc: {len(CLASSES)}
names: {CLASSES}

# Merged from dataset versions 1, 2, 3
# Split: {n_train} train / {n_valid} valid / {n_test} test
"""
    yaml_path.write_text(content)
    print(f"  Written: {yaml_path}")


def main():
    print("=" * 60)
    print("SafeWatch Dataset Merger & Splitter")
    print("=" * 60)

    # Collect all image+label pairs
    all_pairs = collect_all_pairs()
    total = len(all_pairs)
    print(f"\nTotal valid pairs found: {total}")

    # Shuffle deterministically
    random.seed(SEED)
    random.shuffle(all_pairs)

    # Calculate split indices
    n_train = int(total * TRAIN_RATIO)
    n_valid = int(total * VALID_RATIO)
    n_test = total - n_train - n_valid

    train_pairs = all_pairs[:n_train]
    valid_pairs = all_pairs[n_train:n_train + n_valid]
    test_pairs  = all_pairs[n_train + n_valid:]

    print(f"Split (70/15/15):  {n_train} train  /  {n_valid} valid  /  {n_test} test")

    # Clean output dir if it exists
    if OUTPUT_DIR.exists():
        shutil.rmtree(OUTPUT_DIR)
        print(f"\nCleared existing: {OUTPUT_DIR}")

    # Copy files
    print("\nCopying files...")
    copy_pairs(train_pairs, "train")
    print(f"  train: {n_train} pairs")
    copy_pairs(valid_pairs, "valid")
    print(f"  valid: {n_valid} pairs")
    copy_pairs(test_pairs, "test")
    print(f"  test:  {n_test} pairs")

    # Write data.yaml
    print("\nWriting data.yaml...")
    write_data_yaml(n_train, n_valid, n_test)

    print("\n" + "=" * 60)
    print(f"Done!  Output: {OUTPUT_DIR}")
    print("=" * 60)


if __name__ == "__main__":
    main()
