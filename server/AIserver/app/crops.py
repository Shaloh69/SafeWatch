"""
SafeWatch — face/person crop generation.

SAFEWATCH_MODEL_TRAINING.md C1b: two crop types generated from the same
tracklet-resolution moment as C1a (whichever frame scored best for
quality/pose) -- a tight face crop (identity) and a wider person crop
(full context: PPE state, posture, what a poor-quality face crop alone
can't show). A frame can have multiple people in view, so the person box
belonging to a given detected face isn't automatically known -- PPE
detection and face detection are two independent passes over the same
frame -- match_person_box() disambiguates which one to crop.
"""

from typing import Optional

import cv2
import numpy as np


def match_person_box(face_bbox: dict, person_boxes: list[dict]) -> Optional[dict]:
    """Picks the person box most likely to belong to this face: the one
    whose region contains the face's center point (a face should sit inside
    its owner's body box), tie-broken by the smallest matching box -- the
    tightest fit is more likely correct than a larger box that happens to
    also contain the point. Returns None if no person box contains the
    face at all (PPE detection missed this person, or ran at a different
    confidence threshold than face detection)."""
    fx = face_bbox["x"] + face_bbox["width"] / 2
    fy = face_bbox["y"] + face_bbox["height"] / 2

    candidates = [
        p for p in person_boxes
        if p["x"] <= fx <= p["x"] + p["width"] and p["y"] <= fy <= p["y"] + p["height"]
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda p: p["width"] * p["height"])


def crop_image(image_bytes: bytes, bbox: dict, padding_ratio: float = 0.15) -> bytes:
    """Crops `bbox` out of the full frame with a small padding margin for
    context (a face crop with zero margin looks unnaturally tight), clamped
    to the actual image bounds. Returns re-encoded JPEG bytes."""
    nparr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("could not decode image for cropping")
    h, w = img.shape[:2]

    x, y, bw, bh = bbox["x"], bbox["y"], bbox["width"], bbox["height"]
    pad_x, pad_y = int(bw * padding_ratio), int(bh * padding_ratio)
    x1 = max(0, x - pad_x)
    y1 = max(0, y - pad_y)
    x2 = min(w, x + bw + pad_x)
    y2 = min(h, y + bh + pad_y)

    crop = img[y1:y2, x1:x2]
    if crop.size == 0:
        raise ValueError(f"empty crop region for bbox={bbox} on a {w}x{h} image")

    ok, buf = cv2.imencode(".jpg", crop)
    if not ok:
        raise ValueError("failed to encode crop as JPEG")
    return buf.tobytes()
