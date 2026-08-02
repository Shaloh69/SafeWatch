"""
Frame/photo quality scoring — shared between enrollment-time rejection
(SAFEWATCH_MODEL_TRAINING.md C1: "reject blurry, poorly-lit, or heavily-
occluded photos at enrollment") and tracklet frame scoring (C1a: "score
each frame in the tracklet by a cheap blur metric... and how close to
frontal the estimated head pose is"). Built once, used both places, rather
than duplicating the blur metric when C1a's tracker needs it too.
"""

import cv2
import numpy as np

# Variance-of-Laplacian: standard cheap sharpness metric (higher = sharper).
# This default is a starting point, not a calibrated value -- real blur
# scores depend heavily on camera resolution/lighting/compression, and
# should be sanity-checked against actual enrollment photos from the real
# camera setup before trusting it in production (same "calibrate against
# real data" principle C1 applies to the similarity threshold).
BLUR_THRESHOLD = 100.0

# InsightFace's own face-detection confidence, used as a cheap occlusion/
# visibility proxy -- a heavily occluded or off-axis face typically scores
# lower here even before any dedicated occlusion model would be needed.
MIN_DET_SCORE = 0.5


def blur_score(image_bgr: np.ndarray) -> float:
    """Variance of the Laplacian over the grayscale image. Higher = sharper."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(gray, cv2.CV_64F).var())


def is_acceptable_quality(image_bgr: np.ndarray, det_score: float) -> tuple[bool, str | None]:
    """Returns (acceptable, reason) -- reason is None when acceptable."""
    blur = blur_score(image_bgr)
    if blur < BLUR_THRESHOLD:
        return False, f"Image too blurry (sharpness {blur:.1f}, need >= {BLUR_THRESHOLD:.0f})"
    if det_score < MIN_DET_SCORE:
        return False, f"Face not clearly visible (detection confidence {det_score:.2f}, need >= {MIN_DET_SCORE:.2f})"
    return True, None
