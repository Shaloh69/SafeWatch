@echo off
REM SafeWatch label tool — standalone .exe packaging (SAFEWATCH_MODEL_TRAINING.md B3/B5).
REM Run this from a machine with the dev venv already set up (start.bat).
REM Output: dist\SafeWatchLabelTool.exe — no Python install needed to run it.

call .venv\Scripts\activate.bat

echo Building standalone .exe (this bundles ultralytics/torch — expect a large
echo output file and several minutes to build)...

pyinstaller --onefile --windowed --name SafeWatchLabelTool ^
    --add-data "keybinds.json;." ^
    --add-data "..\..\server\AIserver\app\models\ppe_taxonomy.json;." ^
    label_tool.py

echo.
echo Done. Output: dist\SafeWatchLabelTool.exe
echo Run it with:  SafeWatchLabelTool.exe --images C:\path\to\images
