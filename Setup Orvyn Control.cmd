@echo off
setlocal
cd /d "%~dp0"
echo Installing Orvyn's Windows computer-control dependencies in this folder.
where py.exe >nul 2>&1
if errorlevel 1 (
    python -m venv "%~dp0.control-venv"
) else (
    py -3 -m venv "%~dp0.control-venv"
)
if errorlevel 1 goto failed
"%~dp0.control-venv\Scripts\python.exe" -m pip install -r "%~dp0control-requirements.txt"
if errorlevel 1 goto failed
echo Setup complete. Run Connect Orvyn.cmd to connect the hosted workspace.
pause
exit /b 0
:failed
echo Setup failed. Check that Python 3.10 or newer and internet access are available.
pause
exit /b 1
