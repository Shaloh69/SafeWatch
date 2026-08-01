@echo off
REM SafeWatch label tool — development launcher (SAFEWATCH_MODEL_TRAINING.md B3).
REM For daily labeling use once stable, use the packaged .exe instead
REM (build_exe.bat) — no Python install needed on the labeling machine.

echo ================================================
echo  SafeWatch Label Tool (dev mode)
echo ================================================
echo.

if not exist ".venv" (
    echo Creating virtual environment...
    python -m venv .venv
)

call .venv\Scripts\activate.bat

pip install -r requirements.txt --quiet

if "%~1"=="" (
    echo Usage: start.bat ^<images_folder^> [model.pt]
    echo   e.g. start.bat C:\path\to\images
    echo        start.bat C:\path\to\images ..\..\runs\train\safewatch_ppe_bootstrap\weights\best.pt
    exit /b 1
)

if "%~2"=="" (
    python label_tool.py --images "%~1"
) else (
    python label_tool.py --images "%~1" --model "%~2"
)
