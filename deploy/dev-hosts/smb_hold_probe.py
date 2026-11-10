"""Watcher clock-skew probe, kiosk half: scan <dir> (the SMB share's camera_99) every --every s for --for s with the
worker's real rule (segments.finished + SizeHold on this process's monotonic clock) and print one line per scan:
the newest file's size, its mtime age by THIS PC's clock, and whether it counts as finished. No DB.
    python smb_hold_probe.py \\\\100.73.32.85\\SafeWatchDevRec\\camera_99 [--for 120] [--every 15] [--quiet 30]
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server" / "AIserver"))
from app.worker import segments  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("dir", type=Path)
ap.add_argument("--for", dest="total", type=float, default=120)
ap.add_argument("--every", type=float, default=15)
ap.add_argument("--quiet", type=float, default=30)
a = ap.parse_args()

hold, t0, first_done = segments.SizeHold(), time.monotonic(), None
while time.monotonic() - t0 <= a.total:
    files = [{"name": f.name, "mtime": f.stat().st_mtime, "size": f.stat().st_size} for f in a.dir.iterdir() if f.is_file()]
    now = time.time()
    newest = max(files, key=lambda f: f["name"]) if files else None
    old_rule = segments.finished(files, now, a.quiet, "Asia/Manila")            # mtime only (before the fix)
    new_rule = segments.finished(files, now, a.quiet, "Asia/Manila",
                                 lambda f: hold.steady(f["name"], f["size"], time.monotonic(), a.quiet))
    t = time.monotonic() - t0
    if new_rule and first_done is None:
        first_done = t
    print(f"t={t:5.1f}s size={newest and newest['size']} mtime_age={newest and now - newest['mtime']:.1f}s "
          f"mtime-only={'FINISHED' if old_rule else 'held'} with-size={'FINISHED' if new_rule else 'held'}", flush=True)
    time.sleep(a.every)
print(f"first FINISHED with the size rule at t={first_done}")
