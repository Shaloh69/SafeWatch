"""The PPE class list and its rules, with NO model import (torch-free), so the offline worker's pure modules and the
OpenVINO engine can use them without loading ultralytics/torch. ppe_detector.py re-exports everything here.

S4.2: ONE class list, in ppe_taxonomy.json next to this file (CLASSES.md §1). Its order is the model's class-id
order; the label tool reads the same file.
"""
import json
import logging
from pathlib import Path

logger = logging.getLogger("app.models.ppe_detector")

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
