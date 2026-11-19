"""D-16 (S3.7): PPE item boxes belong to the person box that contains them; the verdict is per person,
not per frame. Seen failing first against the frame-level behaviour (persons.py stub, 2026-11-10)."""
from app.worker import persons as P

# two people side by side; A wears everything, B's eye shield is on the forehead (improper)
A = [100, 100, 300, 700]
B = [500, 120, 700, 720]


def items_for(px, eye):
    x1, y1, x2, y2 = px
    w, h = x2 - x1, y2 - y1
    return [
        {"cls": eye, "box": [x1 + .3 * w, y1 + .05 * h, x1 + .7 * w, y1 + .1 * h]},
        {"cls": "upper_ppe_proper", "box": [x1 + .1 * w, y1 + .2 * h, x1 + .9 * w, y1 + .5 * h]},
        {"cls": "lower_ppe_proper", "box": [x1 + .1 * w, y1 + .5 * h, x1 + .9 * w, y1 + .85 * h]},
        {"cls": "steel_toe_proper", "box": [x1 + .1 * w, y1 + .9 * h, x1 + .9 * w, y1 + 1.0 * h]},
    ]


def test_two_people_one_missing_eye_shield_only_that_person_flagged():
    items = items_for(A, "eyeshield_proper") + items_for(B, "eyeshield_improper")
    per = P.frame_items_by_person([A, B], items)
    assert per[0]["eyeshield"] == "proper", "A is wearing the eye shield properly"
    assert per[1]["eyeshield"] == "improper"
    assert P.status_of(per[0]) == ("COMPLIANT", [])
    assert P.status_of(per[1]) == ("NON_COMPLIANT", ["eyeshield_improper"])


def test_item_outside_every_person_is_ignored():
    stray = [{"cls": "steel_toe_improper", "box": [900, 900, 950, 950]}]
    per = P.frame_items_by_person([A], items_for(A, "eyeshield_proper") + stray)
    assert per[0]["steel_toe"] == "proper"


def test_overlapping_people_item_goes_to_the_box_containing_most_of_it():
    front = [400, 100, 600, 700]
    behind = [350, 50, 650, 650]   # bigger box partly behind; boots below it belong to `front`
    per = P.frame_items_by_person([front, behind], [{"cls": "steel_toe_improper", "box": [420, 660, 580, 700]}])
    assert per[0].get("steel_toe") == "improper" and "steel_toe" not in per[1]


def test_track_aggregation_per_category_across_frames():
    # a walker: boots only visible far away (early frames), eye shield only close up (late frames)
    frames = [{"steel_toe": "proper", "lower_ppe": "proper", "upper_ppe": "proper"}] * 4 + \
             [{"eyeshield": "proper", "upper_ppe": "proper"}] * 4
    assert P.aggregate_track(frames, min_violation_frames=3) == ("COMPLIANT", [])


def test_track_violation_needs_min_frames_and_never_reads_compliant():
    base = {"steel_toe": "proper", "lower_ppe": "proper", "upper_ppe": "proper"}
    two_bad = [{**base, "eyeshield": "improper"}] * 2
    assert P.aggregate_track(two_bad, 3) == ("UNKNOWN", []), "2 frames: not confirmed, not compliant either"
    three_bad = [{**base, "eyeshield": "improper"}] * 3
    assert P.aggregate_track(three_bad, 3) == ("NON_COMPLIANT", ["eyeshield_improper"])
    assert P.aggregate_track([base] * 5, 3) == ("UNKNOWN", []), "eye shield never seen: undetermined"
    assert P.aggregate_track([], 3) == ("UNKNOWN", [])


def test_majority_per_item(  # owner 2026-11-19 (AskUserQuestion "Majority wins"), seen on event 138
):
    ok = {"eyeshield": "proper", "lower_ppe": "proper", "upper_ppe": "proper", "steel_toe": "proper"}
    # steel-toe seen OK on 24 frames and wrong on 11 (one foot misread): OK, not a violation
    frames = [ok] * 24 + [{**ok, "steel_toe": "improper"}] * 11
    assert P.aggregate_track(frames, 3) == ("COMPLIANT", [])
    # coverall top wrong more often than OK (22 vs 17): still a violation
    frames = [ok] * 17 + [{**ok, "upper_ppe": "improper"}] * 22
    assert P.aggregate_track(frames, 3) == ("NON_COMPLIANT", ["upper_ppe_improper"])
    # a tie is not "more often": OK
    frames = [ok] * 5 + [{**ok, "eyeshield": "improper"}] * 5
    assert P.aggregate_track(frames, 3) == ("COMPLIANT", [])
    # never seen OK, wrong on 3: violation (unchanged)
    frames = [{k: v for k, v in ok.items() if k != "eyeshield"}] * 10 + [{**ok, "eyeshield": "improper"}] * 3
    assert P.aggregate_track(frames, 3) == ("NON_COMPLIANT", ["eyeshield_improper"])
