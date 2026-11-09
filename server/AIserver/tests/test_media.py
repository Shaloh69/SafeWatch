"""S3.0c motion pre-pass: which stretches of a segment go to the models (pure part; no ffmpeg)."""
from app.worker.media import stretches


def test_quiet_segment_decodes_nothing():
    assert stretches([0.0] * 50, fps=5, min_area=0.002) == []


def test_walkby_padded_and_clamped():
    s = [0.0] * 50
    for i in range(10, 20):      # motion 2.0 .. 3.8 s
        s[i] = 0.05
    assert stretches(s, fps=5, min_area=0.002, gap_s=1.5, pad_s=1.0) == [(1.0, 5.0)]


def test_close_walkbys_merge_far_ones_do_not():
    s = [0.0] * 100
    for i in (10, 11, 15, 16, 60, 61):   # 2.0-2.2 s and 3.0-3.2 s (1 s apart) ; 12.0-12.2 s
        s[i] = 0.05
    got = stretches(s, fps=5, min_area=0.002, gap_s=1.5, pad_s=0.0)
    assert [(round(a, 1), round(b, 1)) for a, b in got] == [(2.0, 3.4), (12.0, 12.4)]


def test_motion_at_the_edges_is_clamped_to_the_segment():
    s = [0.05] + [0.0] * 8 + [0.05]
    got = stretches(s, fps=5, min_area=0.002, gap_s=0.1, pad_s=1.0)
    assert got[0][0] == 0.0 and got[-1][1] == 2.0
