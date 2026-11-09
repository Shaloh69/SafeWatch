"""Per-camera entrance region (D-18, S3.7). Pure functions: no model, no DB.

A camera's `cameras.entrance_region` is a polygon in NORMALISED frame coordinates (0..1, x right, y down), as
JSON: [[x, y], [x, y], [x, y], ...] (3..64 points; APIserver validates the same shape on save). It marks the FLOOR inside the room where a person who walked
in stands. A track is a walk-by only if its foot point (bottom-centre of the person box) is inside the polygon on
at least REGION_MIN_FRAMES frames; people seen through the open door, outside the room, never step into it
(real footage 0084, 2026-11-10). NULL = no region: every track counts (the behaviour before D-18).

The whole frame still goes to the models (a walker's far frames still give the boots view, D-16 aggregation);
the region only decides who is a walk-by. REGION_MIN_FRAMES is an UNCALIBRATED starting value (CLAUDE.md
threshold rule): 1 leans towards never missing a walk-by.
"""
from __future__ import annotations

import json
import os

REGION_MIN_FRAMES = int(os.getenv("REGION_MIN_FRAMES", "1"))
MAX_POINTS = 64     # same cap as APIserver src/services/entranceRegion.js

Polygon = list[tuple[float, float]]


def parse(value) -> Polygon | None:
    """JSON text or a list of [x, y] -> polygon; None/'' -> None. Raises ValueError on anything else."""
    if value is None or value == "":
        return None
    if isinstance(value, (bytes, bytearray)):
        value = value.decode()
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError as e:
            raise ValueError(f"entrance_region is not JSON: {e}") from None
    if not isinstance(value, list) or not 3 <= len(value) <= MAX_POINTS:
        raise ValueError(f"entrance_region must be a list of 3..{MAX_POINTS} [x, y] points")
    poly = []
    for p in value:
        if not isinstance(p, (list, tuple)) or len(p) != 2 or not all(isinstance(c, (int, float)) for c in p):
            raise ValueError("entrance_region points must be [x, y] numbers")
        x, y = float(p[0]), float(p[1])
        if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
            raise ValueError("entrance_region coordinates are normalised: 0..1")
        poly.append((x, y))
    return poly


def inside(x: float, y: float, poly: Polygon) -> bool:
    """Even-odd ray cast; a point on the bottom/right image edge (y or x == 1.0) counts as inside."""
    n, hit = len(poly), False
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def foot_inside(box, poly: Polygon, width: int, height: int) -> bool:
    x = (box[0] + box[2]) / 2 / width
    y = min(box[3] / height, 1.0 - 1e-6)     # feet cut by the bottom edge: just inside the frame
    return inside(x, y, poly)
