"""R-9 (user, 2026-10-19): detection only inside class windows; unsupervised (outside-class) alerts are retired.
The legacy frame path (app/main.py, debug only since R-14) must not create or relay them any more. Source-level check
(importing main.py would load the models): no call to the old writer, no relay of the old event, writer gone from db.py.
The unsupervised_alerts table itself stays for history."""
import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"


def calls_and_strings(path: Path) -> tuple[set[str], set[str]]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names = {n.attr if isinstance(n, ast.Attribute) else n.id if isinstance(n, ast.Name) else n.name
             for n in ast.walk(tree) if isinstance(n, (ast.Attribute, ast.Name, ast.FunctionDef, ast.AsyncFunctionDef))}
    strings = {n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)}
    return names, strings


def test_frame_path_no_longer_writes_or_relays_unsupervised_alerts():
    names, strings = calls_and_strings(APP / "main.py")
    assert "create_unsupervised_alert" not in names
    assert "get_last_unsupervised_alert_gap_seconds" not in names
    assert "safety:unsupervised_alert" not in strings


def test_db_has_no_unsupervised_writer():
    names, _ = calls_and_strings(APP / "db.py")
    assert "create_unsupervised_alert" not in names
