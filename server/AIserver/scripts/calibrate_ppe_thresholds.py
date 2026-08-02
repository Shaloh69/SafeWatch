"""
SafeWatch — per-class PPE confidence threshold calibration.

SAFEWATCH_DETECTION_RELIABILITY.md Fix 3: "Calibrate per PPE class using
real validation data from the actual deployment camera, the same discipline
already required for the face-recognition similarity threshold (Part C,
C1)." app/models/ppe_detector.py's PER_CLASS_CONFIDENCE_THRESHOLDS has been
an all-empty (falls back to the single global default) placeholder since it
was added -- this is the "actually examine it" step, same role
scripts/calibrate_threshold.py plays for SIMILARITY_THRESHOLD.

Method: runs a trained PPE model against a YOLO-format validation set
(images/ + labels/, ground-truth boxes), matches predictions to ground
truth per class by IoU, and sweeps candidate confidence thresholds
per class reporting false positives (predicted, no matching ground-truth
box) and false negatives (ground-truth box, no matching prediction above
threshold) at each -- never collapsed into one accuracy number (§5 Verify).
Suggests the threshold minimizing FP+FN per class, but doesn't edit
ppe_detector.py automatically -- same reasoning as the face-threshold
script: how much validation data to trust before changing a live threshold
is a judgment call.

Usage:
  python scripts/calibrate_ppe_thresholds.py --model <path-to-trained.pt> --data <yolo-dataset-dir>

`--data` must contain images/ and labels/ subfolders (YOLO format: one
class_id cx cy w h line per box, normalized 0-1) -- e.g. a held-out split
from scripts/dataset/merged/, or (once it exists) real labeled footage
pulled from the actual deployment camera, which is what this MUST be run
against before trusting the result for production use (a public/bootstrap
validation set can't tell you what THIS camera's false positives look
like -- same caveat as Fix 2 and Fix 4).
"""

import argparse
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.models.ppe_detector import PPEDetector, CLASSES  # noqa: E402


def load_ground_truth(label_path: Path, img_w: int, img_h: int, classes: list[str]) -> list[dict]:
    boxes = []
    if not label_path.exists():
        return boxes
    for line in label_path.read_text().strip().splitlines():
        if not line.strip():
            continue
        parts = line.split()
        cls_id = int(parts[0])
        cx, cy, w, h = (float(v) for v in parts[1:5])
        x1 = (cx - w / 2) * img_w
        y1 = (cy - h / 2) * img_h
        x2 = (cx + w / 2) * img_w
        y2 = (cy + h / 2) * img_h
        boxes.append({"class": classes[cls_id], "bbox": (x1, y1, x2, y2)})
    return boxes


def iou(a: tuple, b: tuple) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = (ax2 - ax1) * (ay2 - ay1)
    area_b = (bx2 - bx1) * (by2 - by1)
    return inter / (area_a + area_b - inter)


IOU_MATCH_THRESHOLD = 0.5


def evaluate_at_threshold(
    predictions_by_image: dict[str, list[dict]],
    ground_truth_by_image: dict[str, list[dict]],
    cls: str,
    threshold: float,
) -> tuple[int, int, int]:
    """Returns (true_positives, false_positives, false_negatives) for one
    class at one confidence threshold, across every image."""
    tp = fp = fn = 0
    for image_name, gt_boxes in ground_truth_by_image.items():
        gt_this_class = [b["bbox"] for b in gt_boxes if b["class"] == cls]
        preds_this_class = [
            p["bbox"] for p in predictions_by_image.get(image_name, [])
            if p["class"] == cls and p["confidence"] >= threshold
        ]

        matched_gt = set()
        for pred_box in preds_this_class:
            best_iou, best_idx = 0.0, None
            for i, gt_box in enumerate(gt_this_class):
                if i in matched_gt:
                    continue
                score = iou(pred_box, gt_box)
                if score > best_iou:
                    best_iou, best_idx = score, i
            if best_iou >= IOU_MATCH_THRESHOLD:
                tp += 1
                matched_gt.add(best_idx)
            else:
                fp += 1
        fn += len(gt_this_class) - len(matched_gt)

    return tp, fp, fn


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=Path, required=True, help="Path to a trained PPE .pt checkpoint")
    parser.add_argument("--data", type=Path, required=True, help="YOLO-format dataset dir (contains images/, labels/)")
    parser.add_argument("--device", type=str, default="cpu")
    parser.add_argument("--thresholds", type=str, default="0.15,0.25,0.35,0.45,0.55,0.65,0.75",
                         help="Comma-separated candidate thresholds to sweep")
    args = parser.parse_args()

    img_dir = args.data / "images"
    lbl_dir = args.data / "labels"
    if not img_dir.exists():
        parser.error(f"{img_dir} does not exist -- --data must contain images/ and labels/")

    detector = PPEDetector(model_path=str(args.model), device=args.device, confidence=0.05)
    candidate_thresholds = [float(t) for t in args.thresholds.split(",")]

    predictions_by_image: dict[str, list[dict]] = {}
    ground_truth_by_image: dict[str, list[dict]] = {}

    image_paths = sorted([p for p in img_dir.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png")])
    print(f"Running inference on {len(image_paths)} image(s) from {img_dir} at a low confidence floor (0.05)"
          f" so every candidate threshold above can be evaluated from one pass...")

    for i, img_path in enumerate(image_paths):
        image_bytes = img_path.read_bytes()
        result = detector.detect(image_bytes, confidence=0.05)
        predictions_by_image[img_path.name] = [
            {"class": d["class"], "confidence": d["confidence"],
             "bbox": (d["bbox"]["x"], d["bbox"]["y"],
                      d["bbox"]["x"] + d["bbox"]["width"], d["bbox"]["y"] + d["bbox"]["height"])}
            for d in result["detections"]
        ]

        import cv2
        import numpy as np
        img = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
        h, w = img.shape[:2]
        ground_truth_by_image[img_path.name] = load_ground_truth(
            lbl_dir / (img_path.stem + ".txt"), w, h, CLASSES
        )

        if (i + 1) % 50 == 0:
            print(f"  ...{i + 1}/{len(image_paths)}")

    print(f"\n{'Class':<20} {'Threshold':>10} {'TP':>6} {'FP':>6} {'FN':>6}   (best = lowest FP+FN)")
    print("-" * 60)

    suggested: dict[str, float] = {}
    for cls in CLASSES:
        total_gt = sum(1 for boxes in ground_truth_by_image.values() for b in boxes if b["class"] == cls)
        if total_gt == 0:
            print(f"{cls:<20} -- no ground-truth boxes for this class in --data, skipped")
            continue

        best_threshold, best_error = candidate_thresholds[0], float("inf")
        for t in candidate_thresholds:
            tp, fp, fn = evaluate_at_threshold(predictions_by_image, ground_truth_by_image, cls, t)
            print(f"{cls:<20} {t:>10.2f} {tp:>6} {fp:>6} {fn:>6}")
            if fp + fn < best_error:
                best_error = fp + fn
                best_threshold = t
        suggested[cls] = best_threshold
        print(f"  -> suggested for {cls}: {best_threshold}\n")

    print("=" * 60)
    print("Suggested PER_CLASS_CONFIDENCE_THRESHOLDS (paste into app/models/ppe_detector.py if these")
    print("differ meaningfully from the current global default -- this script doesn't edit that file")
    print("automatically):")
    print(suggested)
    print("\nIMPORTANT: this must be re-run against real footage from the actual deployment camera")
    print("before trusting these numbers for production use -- a bootstrap/public/development")
    print("validation set can tell you the TOOL works, not what this specific camera's real false")
    print("positives and false negatives look like (SAFEWATCH_DETECTION_RELIABILITY.md §6).")


if __name__ == "__main__":
    main()
