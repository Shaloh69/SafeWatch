from ultralytics import YOLO
import cv2
import json
import numpy as np
from pathlib import Path
from typing import Optional
import logging

logger = logging.getLogger(__name__)

# Class list + rules live in ppe_classes.py (torch-free, shared with the worker's OpenVINO engine); re-exported here.
from app.models.ppe_classes import (  # noqa: E402,F401
    CLASSES, PER_CLASS_CONFIDENCE_THRESHOLDS, REQUIRED_CATEGORIES, TAXONOMY, VIOLATION_CLASSES,
    ModelTaxonomyMismatch, check_model_names,
)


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
