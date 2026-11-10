"""List which imported DLLs of a Windows .pyd/.dll can't be found next to it, in the Python app folder or System32.
Usage: python dll_deps.py <file.pyd|dll> [...]   (needs `pip install pefile` in the venv)"""
import os
import sys

import pefile

app = os.path.dirname(sys._base_executable)
sysdir = os.path.join(os.environ["SystemRoot"], "System32")
for f in sys.argv[1:]:
    pe = pefile.PE(f, fast_load=True)
    pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"]])
    here = os.path.dirname(f)
    missing = []
    for e in getattr(pe, "DIRECTORY_ENTRY_IMPORT", []):
        n = e.dll.decode()
        if n.lower().startswith(("api-ms-win", "ext-ms-win")):
            continue
        if not any(os.path.exists(os.path.join(d, n)) for d in (here, app, sysdir)):
            missing.append(n)
    print(f"{os.path.basename(f)}: missing {missing or 'nothing'}")
