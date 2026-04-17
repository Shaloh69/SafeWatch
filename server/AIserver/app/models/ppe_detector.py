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

        results = self.model.predict(
            source=image,
            conf=conf,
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

        return {
            "detections": detections,
            "total_detections": len(detections),
            "violations": violations,
            "has_violations": len(violations) > 0,
            "compliance_status": "NON_COMPLIANT" if violations else "COMPLIANT",
        }
