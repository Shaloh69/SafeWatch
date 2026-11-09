from ultralytics import YOLO
import cv2
import json
import numpy as np
from pathlib import Path
from typing import Optional
import logging

logger = logging.getLogger(__name__)

# S4.2: ONE class list, in ppe_taxonomy.json next to this file (CLASSES.md §1). Its order is the
# model's class-id order; the label tool reads the same file.
TAXONOMY = json.loads((Path(__file__).with_name("ppe_taxonomy.json")).read_text(encoding="utf-8"))
CLASSES: list[str] = list(TAXONOMY["classes"])

# The `_improper` class of each category is a violation
VIOLATION_CLASSES = {c["improper"] for c in TAXONOMY["categories"].values()}


class ModelTaxonomyMismatch(RuntimeError):
    """The model's class names are not ppe_taxonomy.json's `classes` (S4.2)."""


def check_model_names(names: dict | list) -> None:
    """S4.2 startup assertion: the model's `names` (id → name) must equal CLASSES exactly, in order.
    A model trained on another taxonomy would otherwise put every box under the wrong class."""
    got = [names[i] for i in sorted(names)] if isinstance(names, dict) else list(names)
    if got != CLASSES:
        logger.error("PPE model classes do not match ppe_taxonomy.json")
        logger.error(f"  model    ({len(got)}): {got}")
        logger.error(f"  taxonomy ({len(CLASSES)}): {CLASSES}")
        raise ModelTaxonomyMismatch(f"PPE model classes {got} != taxonomy {CLASSES}")
    logger.info(f"PPE model classes match ppe_taxonomy.json ({len(CLASSES)}): {CLASSES}")

# SAFEWATCH_DETECTION_RELIABILITY.md Fix 3: the single global confidence
# threshold (CONFIDENCE_THRESHOLD, passed to __init__) is tuned for benchmark
# scores, not this deployment's tolerance for false positives -- a visually
# distinctive class (a bright safety vest) can likely tolerate a lower
# threshold than one that resembles background clutter more easily (a helmet
# against a cluttered workshop). Every class defaults to CONFIDENCE_THRESHOLD
# until real per-class numbers exist -- these are UNCALIBRATED starting
# points, same status as SIMILARITY_THRESHOLD/POSSIBLE_MATCH_THRESHOLD were
# before scripts/calibrate_threshold.py, pending a trained PPE model and real
# footage from the actual deployment camera to run
# scripts/calibrate_ppe_thresholds.py against (§5 Verify: report the FP/FN
# trade-off actually chosen at, not just a single global guess).
PER_CLASS_CONFIDENCE_THRESHOLDS: dict[str, float] = {}

# The 4 PPE categories the model judges proper/improper (eyeshield, upper_ppe, lower_ppe,
# steel_toe; no helmet, CLASSES.md). Helpers such as "person" are not part of the verdict. A
# category with neither label detected (occluded, out of frame) can't be judged either way —
# that's a genuinely different case from "detected and worn correctly."
REQUIRED_CATEGORIES = {k: (c["proper"], c["improper"]) for k, c in TAXONOMY["categories"].items()}


class PPEDetector:
    def __init__(self, model_path: str, device: str = "cpu", confidence: float = 0.5):
        self.device = device
        self.confidence = confidence
        try:
            self.model = YOLO(model_path)
            self.model.to(device)
            logger.info(f"PPE model loaded from {model_path} on {device}")
        except Exception as e:
            logger.error(f"Failed to load PPE model: {e}")
            raise RuntimeError(f"Could not load model at {model_path}: {e}")
        check_model_names(self.model.names)   # S4.2: refuse a model on another taxonomy

    def detect(self, image_bytes: bytes, confidence: Optional[float] = None) -> dict:
        nparr = np.frombuffer(image_bytes, np.uint8)
        image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image")
        return self.detect_array(image, confidence)

    def detect_array(self, image: np.ndarray, confidence: Optional[float] = None) -> dict:
        """Same as detect() on an already-decoded BGR frame (the offline worker decodes video itself)."""
        conf = confidence if confidence is not None else self.confidence

        # Predict at the lowest threshold any class might actually want
        # (Fix 3's per-class thresholds can go below the global default for
        # visually distinctive classes) -- per-class filtering happens
        # below, so nothing a per-class threshold would keep gets discarded
        # here first.
        predict_floor = min([conf, *PER_CLASS_CONFIDENCE_THRESHOLDS.values()], default=conf)
        results = self.model.predict(
            source=image,
            conf=predict_floor,
            iou=0.45,
            verbose=False,
        )

        detections = []
        violations = []

        if results:
            for box in results[0].boxes:
                cls_id  = int(box.cls[0].cpu().numpy())
                score   = float(box.conf[0].cpu().numpy())
                x1, y1, x2, y2 = box.xyxy[0].cpu().numpy().tolist()

                label = CLASSES[cls_id]   # equal to model.names, checked at load (S4.2)

                # Fix 3: per-class threshold, falling back to the global
                # default for any class without a calibrated value yet.
                if score < PER_CLASS_CONFIDENCE_THRESHOLDS.get(label, conf):
                    continue

                det = {
                    "class": label,
                    "confidence": round(score, 3),
                    "bbox": {
                        "x": int(x1),
                        "y": int(y1),
                        "width": int(x2 - x1),
                        "height": int(y2 - y1),
                    },
                    "is_violation": label in VIOLATION_CLASSES,
                }
                detections.append(det)
                if det["is_violation"]:
                    violations.append(label)

        detected_labels = {d["class"] for d in detections}
        undetermined = [
            category
            for category, (proper, improper) in REQUIRED_CATEGORIES.items()
            if proper not in detected_labels and improper not in detected_labels
        ]

        # Policy (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.6): a category the model
        # never saw at all (occluded, out of frame) is not the same thing as
        # "seen and worn correctly" — it must not silently read as COMPLIANT.
        # An explicit violation always wins (we do know something is wrong);
        # otherwise, any undetermined category makes the frame's status
        # UNKNOWN rather than COMPLIANT. This reuses attendance_logs.ppe_status'
        # existing UNKNOWN enum value, which nothing previously ever set.
        if violations:
            compliance_status = "NON_COMPLIANT"
        elif undetermined:
            compliance_status = "UNKNOWN"
        else:
            compliance_status = "COMPLIANT"

        return {
            "detections": detections,
            "total_detections": len(detections),
            "violations": violations,
            "has_violations": len(violations) > 0,
            "undetermined_categories": undetermined,
            "compliance_status": compliance_status,
        }
