"""S1.1 pytest harness for AIserver. Pure-function tests only here: no model, no DB, no network.
Run: cd server/AIserver && .venv-test/Scripts/python.exe -m pytest tests -q"""
import json
import sys
from pathlib import Path

import pytest

AISERVER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AISERVER))
SHARED = AISERVER.parent / "shared"


@pytest.fixture(scope="session")
def window_cases():
    return json.loads((SHARED / "class-window-cases.json").read_text(encoding="utf-8"))
