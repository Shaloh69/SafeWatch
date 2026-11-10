"""worker_status (spec §3.10, R-28): the effective values Settings shows read-only, and a heartbeat that never stops
the worker when the server PC is briefly unreachable."""
import json

from app.models.face_recognizer import POSSIBLE_MATCH_THRESHOLD, SIMILARITY_THRESHOLD
from app.worker import status


class _Engines:
    name = "real"
    backend = "openvino"
    model_path = "D:\\SafeWatch\\server\\AIserver\\models\\ppe_openvino_model\\"


def test_engines_identity_gives_the_name_not_the_path():
    assert status.engines_identity(_Engines()) == ("openvino", "ppe_openvino_model")
    assert status.engines_identity(object()) == (None, None)   # fixture-truth engines


def test_config_carries_the_running_thresholds_flagged_uncalibrated(monkeypatch):
    monkeypatch.setenv("CONFIDENCE_THRESHOLD", "0.5")
    cfg = status.effective_config("real", "openvino", "ppe_openvino_model")
    by_key = {v["key"]: v for v in cfg["values"]}
    assert len(by_key) == len(cfg["values"]), "duplicate keys"
    assert by_key["SIMILARITY_THRESHOLD"]["value"] == SIMILARITY_THRESHOLD
    assert by_key["POSSIBLE_MATCH_THRESHOLD"]["value"] == POSSIBLE_MATCH_THRESHOLD
    assert by_key["PPE_BACKEND"]["value"] == "openvino"
    # CLAUDE.md: every one of these is uncalibrated until calibrate_*.py runs on the deployment camera
    for k in ("SIMILARITY_THRESHOLD", "POSSIBLE_MATCH_THRESHOLD", "CONFIDENCE_THRESHOLD", "PPE_VIOLATION_MIN_FRAMES",
              "PRESENCE_MIN_FRAMES", "MIN_FACE_PX", "MOTION_PIXEL_DELTA", "MOTION_MIN_AREA"):
        assert by_key[k]["calibrated"] is False, k
    assert by_key["PROCESS_FPS"]["calibrated"] is None     # a setting, not a threshold
    json.dumps(cfg)                                          # goes into a JSON column


def test_config_follows_env(monkeypatch):
    monkeypatch.setenv("DETECTION_LEAD_MINUTES", "45")
    by_key = {v["key"]: v for v in status.effective_config("real", "pytorch", "ppe.pt")["values"]}
    assert by_key["DETECTION_LEAD_MINUTES"]["value"] == 45.0
    assert by_key["MODEL"]["value"] == "ppe.pt"


def test_a_failed_beat_is_logged_not_raised(monkeypatch):
    def down(*a, **k):
        raise ConnectionError("server PC unreachable")
    monkeypatch.setattr(status.jobs, "_q", down)
    hb = status.Heartbeat("real", {"values": []})
    assert hb.beat() is False
    hb.set("processing", 7)                                  # must not raise either
    assert (hb.state, hb.job_id) == ("processing", 7)


def test_worker_id_override(monkeypatch):
    monkeypatch.setenv("WORKER_ID", "lab-laptop")
    assert status.worker_id() == "lab-laptop"
