@echo off
echo ================================================
echo  SafeWatch AI Service
echo ================================================
echo.

if not exist ".env" (
    echo .env not found. Creating from .env.example...
    copy .env.example .env
    echo Created .env - edit it if needed
    echo.
)

python -c "import fastapi, ultralytics, uvicorn" >nul 2>&1
if errorlevel 1 (
    echo Dependencies not installed. Run:
    echo   pip install -r requirements-cpu.txt    ^(CPU^)
    echo   pip install -r requirements.txt        ^(GPU^)
    pause
    exit /b 1
)

if not exist "models\ppe.pt" (
    echo WARNING: models\ppe.pt not found.
    echo Train the model first:  python scripts\yoloTraining\train.py
    echo Or copy your .pt file to server\AIserver\models\ppe.pt
    echo.
)

echo Starting on http://localhost:8000
echo Press Ctrl+C to stop
echo ================================================
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
