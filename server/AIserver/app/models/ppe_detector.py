from ultralytics import YOLO
import cv2
import numpy as np
from typing import Optional
import logging

logger = logging.getLogger(__name__)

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

# Any class with "improper" is a violation
VIOLATION_CLASSES = {c for c in CLASSES if "improper" in c}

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

# The 4 PPE categories the model can judge proper/improper for ("head" has no
# improper counterpart in this model, so it isn't part of the compliance
# verdict — see the note in the fix this constant belongs to). A category with
# neither label detected (occluded, out of frame) can't be judged either way —
# that's a genuinely different case from "detected and worn correctly."
REQUIRED_CATEGORIES = {
    "eyeshield": ("eyeshield_proper", "eyeshield_improper"),
    "torso":     ("torso_proper", "torso_improper"),
    "legs":      ("legs_proper", "legs_improper"),
    "steel-toe": ("steel-toe_proper", "steel-toe_improper"),
}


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

    def detect(self, image_bytes: bytes, confidence: Optional[float] = None) -> dict:
        conf = confidence if confidence is not None else self.confidence

        nparr = np.frombuffer(image_bytes, np.uint8)
        image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image")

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

                label = self.model.names.get(cls_id, CLASSES[cls_id] if cls_id < len(CLASSES) else "unknown")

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
