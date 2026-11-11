"""S-8: the AIserver HTTP app is called only by other servers (APIserver, scripts), never by a browser, so it has no
CORS middleware (it had allow_origins=["*"] with credentials), and the machine key is compared in constant time.
Source-level (importing main.py would load the models), like test_r9_retired."""
import ast
from pathlib import Path

MAIN = Path(__file__).resolve().parents[1] / "app" / "main.py"


def _tree():
    return ast.parse(MAIN.read_text(encoding="utf-8"))


def test_no_cors_middleware():
    names = {n.id for n in ast.walk(_tree()) if isinstance(n, ast.Name)}
    assert "CORSMiddleware" not in names


def test_internal_key_compared_in_constant_time():
    fn = next(n for n in ast.walk(_tree()) if isinstance(n, ast.AsyncFunctionDef) and n.name == "require_internal_key")
    calls = {f"{c.func.value.id}.{c.func.attr}" for c in ast.walk(fn)
             if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute) and isinstance(c.func.value, ast.Name)}
    assert "hmac.compare_digest" in calls
    # no plain == / != on the key (the path check `== "/health"` is fine)
    def touches_key(node):
        return any((isinstance(n, ast.Name) and n.id == "expected") or (isinstance(n, ast.Constant) and n.value == "x-internal-key")
                   for n in ast.walk(node))
    assert not any(touches_key(c) and any(isinstance(op, (ast.Eq, ast.NotEq)) for op in c.ops)
                   for c in ast.walk(fn) if isinstance(c, ast.Compare))
