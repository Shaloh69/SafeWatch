"""Worker cost lever (2026-11-10): the torch-free OpenVINO PPE engine must return the SAME boxes, in ORIGINAL frame
pixels, as the PyTorch path. Pure parts only (no model): letterbox geometry and the end-to-end output decode."""
import numpy as np

from app.models import ppe_openvino as P


def test_letterbox_landscape_pads_top_and_bottom_centred():
    img = np.zeros((1080, 1920, 3), np.uint8)
    x, r, (pw, ph) = P.letterbox(img, 1280)
    assert x.shape == (1, 3, 1280, 1280) and x.dtype == np.float32
    assert abs(r - 1280 / 1920) < 1e-9
    assert pw == 0 and ph == (1280 - 720) // 2          # 720 px tall image, 280 px pad above and below
    assert abs(float(x[0, 0, 0, 0]) - 114 / 255) < 1e-6  # ultralytics pad colour
    assert float(x[0, 0, 640, 640]) == 0.0               # image area


def test_decode_maps_back_to_original_pixels_and_filters_by_threshold():
    r, pad = 1280 / 1920, (0, 280)
    # a person box at original (300, 120)-(600, 1000), and a weak eye-shield box below threshold
    ox1, oy1, ox2, oy2 = 300, 120, 600, 1000
    lb = [ox1 * r + pad[0], oy1 * r + pad[1], ox2 * r + pad[0], oy2 * r + pad[1]]
    out = np.zeros((1, 300, 6), np.float32)
    out[0, 0] = [*lb, 0.91, P.CLASSES.index("person")]
    out[0, 1] = [*lb, 0.30, P.CLASSES.index("eyeshield_improper")]
    dets = P.decode(out, r, pad, 1920, 1080, conf=0.5)
    assert len(dets) == 1
    d = dets[0]
    assert d["class"] == "person" and d["confidence"] == 0.91
    assert (d["bbox"]["x"], d["bbox"]["y"], d["bbox"]["width"], d["bbox"]["height"]) == (300, 120, 300, 880)


def test_decode_clips_boxes_to_the_frame():
    out = np.zeros((1, 300, 6), np.float32)
    out[0, 0] = [-20, 270, 1300, 1300, 0.8, P.CLASSES.index("person")]
    d = P.decode(out, 1280 / 1920, (0, 280), 1920, 1080, conf=0.5)[0]["bbox"]
    assert d["x"] == 0 and d["y"] == 0 and d["x"] + d["width"] <= 1920 and d["y"] + d["height"] <= 1080
