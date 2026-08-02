"""
SafeWatch — detection reliability: multi-frame confirmation.

SAFEWATCH_DETECTION_RELIABILITY.md Fix 1: a single frame's detection is not
treated as a real event on its own. Person-presence and PPE-violation
flagging both require a signal to hold across multiple frames of the same
tracked entity before anything downstream (an alert, a logged violation)
fires — the same discipline Part C's face-tracklet work already applies to
identity matching, extended one level earlier.

Config values, not hardcoded — start low (2-3 frames) and tune against real
footage from the actual deployment camera (doc §5 Verify), same discipline
already required for the face-similarity threshold (Part C, C1).
"""

import os

PRESENCE_MIN_FRAMES = int(os.getenv("PRESENCE_MIN_FRAMES", "3"))
PPE_VIOLATION_MIN_FRAMES = int(os.getenv("PPE_VIOLATION_MIN_FRAMES", "3"))


def aggregate_ppe_status(
    statuses: list[str],
    violations_per_frame: list[list[str]],
    min_violation_frames: int = PPE_VIOLATION_MIN_FRAMES,
) -> tuple[str, list[str]]:
    """Collapse a tracked entity's per-frame PPE readings into one verdict.

    NON_COMPLIANT only if it was actually seen on `min_violation_frames` (or
    more) of this same track's frames — a single odd frame (a helmet strap
    mid-adjustment, a momentary detector glitch) isn't the same as genuinely
    not wearing it. Falls back to a majority vote among the remaining
    (COMPLIANT / UNKNOWN) frames otherwise, so a track that's mostly
    COMPLIANT with one NON_COMPLIANT flicker reports COMPLIANT rather than
    UNKNOWN or a false violation.
    """
    if not statuses:
        return "UNKNOWN", []

    non_compliant_idxs = [i for i, s in enumerate(statuses) if s == "NON_COMPLIANT"]
    if len(non_compliant_idxs) >= min_violation_frames:
        violations = sorted({v for i in non_compliant_idxs for v in violations_per_frame[i]})
        return "NON_COMPLIANT", violations

    remaining = [s for s in statuses if s != "NON_COMPLIANT"]
    if not remaining:
        # every frame seen was NON_COMPLIANT, just not enough of them yet to
        # confirm -- honestly UNKNOWN, not a silent downgrade to COMPLIANT.
        return "UNKNOWN", []

    compliant_count = remaining.count("COMPLIANT")
    status = "COMPLIANT" if compliant_count >= len(remaining) - compliant_count else "UNKNOWN"
    return status, []
