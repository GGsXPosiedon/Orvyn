@echo off
setlocal
if exist "%~dp0.control-venv\Scripts\python.exe" (
    "%~dp0.control-venv\Scripts\python.exe" -B "%~dp0orvyn.py" --hosted
    if errorlevel 1 pause
    exit /b
)
where py.exe >nul 2>&1
if errorlevel 1 (
    python -B "%~dp0orvyn.py" --hosted
) else (
    py -3 -B "%~dp0orvyn.py" --hosted
)
if errorlevel 1 pause
