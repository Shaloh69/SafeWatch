"""D-18 entrance region (S3.7): a track is a walk-by only if its FOOT point (bottom-centre of the person box)
is inside the camera's entrance region on at least one frame. People seen through the open door, outside the
room (real footage 0084, 2026-11-10), never step into it. No region configured = every track counts (as before)."""
import numpy as np
import pytest

from app.worker import region as R
from app.worker.walkby import StretchTracker

W, H = 1000, 1000
FLOOR = [[0.0, 0.7], [1.0, 0.7], [1.0, 1.0], [0.0, 1.0]]     # inside the room: the lower 30 % of the frame
FRAME = np.zeros((H, W, 3), np.uint8)


def walk(tracker, boxes_per_frame, fps=5.0):
    for i, boxes in enumerate(boxes_per_frame):
        tracker.update(i / fps, FRAME, [{"cls": "person", "conf": 0.9, "box": b} for b in boxes], [])


def outside_walker(i):    # crosses the doorway far away: feet at y = 0.55 the whole time
    return [100 + 40 * i, 300, 160 + 40 * i, 550]


def entering_walker(i):   # walks towards the camera: feet go 0.60 -> 0.95
    return [450, 300 + 10 * i, 550, 600 + 35 * i]


def test_parse_accepts_json_text_and_lists_and_rejects_bad_shapes():
    assert R.parse(None) is None and R.parse("") is None
    assert R.parse('[[0,0.7],[1,0.7],[1,1]]') == [(0.0, 0.7), (1.0, 0.7), (1.0, 1.0)]
    assert R.parse(FLOOR) == [tuple(p) for p in FLOOR]
    for bad in ('[[0,0],[1,1]]', '[[0,0],[1,1],[2,0]]', '{"x":1}', 'nope', '[[0,0],[1,0],[1]]'):
        with pytest.raises(ValueError):
            R.parse(bad)


def test_foot_point_inside_polygon():
    poly = R.parse(FLOOR)
    assert R.foot_inside([450, 300, 550, 900], poly, W, H)        # feet at y = 0.9
    assert not R.foot_inside([450, 100, 550, 550], poly, W, H)    # feet at y = 0.55 (outside the door)


def test_people_outside_the_door_are_not_walkbys():
    tr = StretchTracker(5.0, region=R.parse(FLOOR))
    walk(tr, [[outside_walker(i), entering_walker(i)] for i in range(10)])
    got = tr.walkers()
    assert len(got) == 1, f"only the walker who entered the room counts, got {len(got)}"
    assert got[0].first_box[0] == 450


def test_no_region_keeps_every_track():
    tr = StretchTracker(5.0)
    walk(tr, [[outside_walker(i), entering_walker(i)] for i in range(10)])
    assert len(tr.walkers()) == 2


def test_dropped_tracks_are_reported_for_the_eval():
    tr = StretchTracker(5.0, region=R.parse(FLOOR))
    walk(tr, [[outside_walker(i), entering_walker(i)] for i in range(10)])
    assert len(tr.outside_region()) == 1
