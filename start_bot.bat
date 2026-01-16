@echo off
echo Starting Baccarat Betting Automator...
echo.
echo Checking dependencies...
pip install -r requirements.txt
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo Error installing dependencies. Please check your internet connection and try again.
    pause
    exit /b
)
echo.
echo Dependencies OK. Launching Bot...
python main.py
pause
