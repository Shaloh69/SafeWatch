"""R-29 (user, 2026-11-10): the worker's PPE backend defaults to OpenVINO; the export folder follows MODEL_PATH so the
worker and the AIserver API can share one .env (MODEL_PATH=./models/ppe.pt)."""
import pytest

from app.worker.engines import openvino_model_dir, ppe_backend


def test_backend_defaults_to_openvino(monkeypatch):
    monkeypatch.delenv("PPE_BACKEND", raising=False)
    assert ppe_backend() == "openvino"


def test_backend_pytorch_and_case(monkeypatch):
    monkeypatch.setenv("PPE_BACKEND", " PyTorch ")
    assert ppe_backend() == "pytorch"


def test_backend_typo_is_refused(monkeypatch):
    monkeypatch.setenv("PPE_BACKEND", "openvio")
    with pytest.raises(ValueError):
        ppe_backend()


def test_openvino_dir_follows_model_path(monkeypatch):
    monkeypatch.delenv("OPENVINO_MODEL_DIR", raising=False)
    monkeypatch.setenv("MODEL_PATH", "./models/ppe.pt")
    assert openvino_model_dir() == "./models/ppe_openvino_model"
    monkeypatch.setenv("MODEL_PATH", "D:/m/run2.PT")
    assert openvino_model_dir() == "D:/m/run2_openvino_model"
    monkeypatch.setenv("MODEL_PATH", "D:/m/exported_folder")
    assert openvino_model_dir() == "D:/m/exported_folder"


def test_openvino_dir_explicit_wins(monkeypatch):
    monkeypatch.setenv("MODEL_PATH", "./models/ppe.pt")
    monkeypatch.setenv("OPENVINO_MODEL_DIR", "D:/elsewhere/ov")
    assert openvino_model_dir() == "D:/elsewhere/ov"
