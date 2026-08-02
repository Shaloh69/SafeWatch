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


def pose_frontality(pose: dict | None) -> float:
    """0.0 = perfectly frontal, larger = further off-axis. Combines pitch
    and yaw (roll -- in-plane head tilt -- doesn't hurt recognition the way
    pitch/yaw do, so it's deliberately excluded from this score) as a simple
    Euclidean magnitude in degrees. `pose` is the {"pitch","yaw","roll"}
    dict face_recognizer.extract_faces() returns (None if InsightFace
    couldn't estimate it, treated as maximally non-frontal so a tracklet
    with no pose data doesn't win purely by default)."""
    if pose is None:
        return float("inf")
    return float(np.hypot(pose["pitch"], pose["yaw"]))


def frame_quality_score(image_bgr: np.ndarray, det_score: float, pose: dict | None) -> float:
    """Single scalar combining sharpness, detection confidence, and pose
    frontality for ranking frames WITHIN a tracklet (C1a: "score each frame
    in the tracklet by (a) a cheap blur metric... and (b) how close to
    frontal the estimated head pose is... then either pick the single
    best-scoring frame for matching or average only the embeddings above a
    quality floor"). Higher is better. Not the same thing as
    is_acceptable_quality's pass/fail gate (enrollment) -- this is a
    *ranking* signal across several already-detected frames of the same
    tracked person, where even the best available frame might be
    imperfect and still needs to be picked as "the best we've got."""
    blur = blur_score(image_bgr)
    frontality_penalty = pose_frontality(pose)  # degrees off-axis; 0 is best
    # Blur and det_score scaled to comparable magnitude with the frontality
    # penalty; weights are a starting point (this project's "calibrate
    # against real data" principle applies here too, once real tracklets
    # from the actual camera exist to tune against).
    return (blur * 0.01) + (det_score * 50.0) - frontality_penalty
