"""Per-PERSON PPE (D-16, S3.7). Pure functions: no model, no DB.

Before: ppe_detector.detect() gave ONE verdict per frame, and every face in that frame inherited it,
so a compliant student next to a non-compliant one was flagged too. Now:
  1. each PPE item box belongs to the person box that contains most of it (>= ITEM_IN_PERSON of the
     item's area; ties -> the tighter person box), items outside every person are dropped;
  2. each person gets per-category states for that frame ({"eyeshield": "proper"|"improper", ...});
  3. a walker's verdict aggregates PER CATEGORY across the whole track (aggregate_track), because a
     walker shows different items at different distances (boots far away, the eye shield close up).
Policy kept (TRACK-RULES §1): undetermined reads UNKNOWN, never COMPLIANT; a violation must hold on
PPE_VIOLATION_MIN_FRAMES frames of the same track (the existing, still uncalibrated, count).
"""
from __future__ import annotations

from app.models.ppe_classes import REQUIRED_CATEGORIES
from app.reliability import PPE_VIOLATION_MIN_FRAMES

CATEGORY_OF = {name: (cat, state) for cat, (proper, improper) in REQUIRED_CATEGORIES.items()
               for name, state in ((proper, "proper"), (improper, "improper"))}
IMPROPER_OF = {cat: improper for cat, (_, improper) in REQUIRED_CATEGORIES.items()}

# Share of an item box that must lie inside a person box to belong to it. A geometric rule, not a
# confidence threshold: half the item inside the body box.
ITEM_IN_PERSON = 0.5


def _area(b) -> float:
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def _inter(a, b) -> float:
    return _area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def owner(box, person_boxes: list) -> int | None:
    """Index of the person box containing most of `box` (xyxy), or None."""
    a = _area(box)
    if a <= 0:
        return None
    best, key = None, None
    for i, p in enumerate(person_boxes):
        share = _inter(box, p) / a
        if share >= ITEM_IN_PERSON:
            k = (share, -_area(p))
            if key is None or k > key:
                best, key = i, k
    return best


def face_owner(face_box, person_boxes: list) -> int | None:
    """Same rule as crops.match_person_box: the person box holding the face's centre, tightest first."""
    cx, cy = (face_box[0] + face_box[2]) / 2, (face_box[1] + face_box[3]) / 2
    hits = [i for i, p in enumerate(person_boxes) if p[0] <= cx <= p[2] and p[1] <= cy <= p[3]]
    return min(hits, key=lambda i: _area(person_boxes[i])) if hits else None


def frame_items_by_person(person_boxes: list, items: list[dict]) -> list[dict[str, str]]:
    """items: [{cls, box(xyxy), ...}] PPE classes only -> per person {category: proper|improper}.
    Within one frame an improper sighting of a category wins over a proper one."""
    out: list[dict[str, str]] = [{} for _ in person_boxes]
    for it in items:
        if it["cls"] not in CATEGORY_OF:
            continue
        i = owner(it["box"], person_boxes)
        if i is None:
            continue
        cat, state = CATEGORY_OF[it["cls"]]
        if out[i].get(cat) != "improper":
            out[i][cat] = state
    return out


def status_of(cats: dict[str, str]) -> tuple[str, list[str]]:
    """One person, one frame."""
    bad = sorted(IMPROPER_OF[c] for c, s in cats.items() if s == "improper")
    if bad:
        return "NON_COMPLIANT", bad
    if all(cats.get(c) == "proper" for c in REQUIRED_CATEGORIES):
        return "COMPLIANT", []
    return "UNKNOWN", []


def aggregate_track(frames: list[dict[str, str]],
                    min_violation_frames: int = PPE_VIOLATION_MIN_FRAMES) -> tuple[str, list[str]]:
    """One walker's verdict from all their frames, per category:
    improper on >= min_violation_frames frames AND on more frames than proper -> violation (MAJORITY, owner
    2026-11-19: a steel-toe seen OK on 24 frames and wrong on 11 was flagged); else seen proper at least once ->
    proper; else undetermined. Any violation -> NON_COMPLIANT; all four proper -> COMPLIANT; else UNKNOWN."""
    verdict: dict[str, str] = {}
    for cat in REQUIRED_CATEGORIES:
        improper = sum(1 for f in frames if f.get(cat) == "improper")
        proper = sum(1 for f in frames if f.get(cat) == "proper")
        if improper >= min_violation_frames and improper > proper:
            verdict[cat] = "improper"
        elif proper:
            verdict[cat] = "proper"
    return status_of(verdict)


def category_counts(frames: list[dict[str, str]]) -> dict[str, dict[str, int]]:
    """For logs / the box JSON: how often each category was seen proper/improper on this track."""
    return {cat: {"proper": sum(f.get(cat) == "proper" for f in frames),
                  "improper": sum(f.get(cat) == "improper" for f in frames)} for cat in REQUIRED_CATEGORIES}
