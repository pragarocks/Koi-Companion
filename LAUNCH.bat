@echo off
echo.
echo  [Quick Launch] Starting Koi Companion...
echo.

REM Check if node_modules exists
if not exist "node_modules\" (
    echo [WARNING] node_modules not found. 
    echo Please run START.bat first to install dependencies.
    echo.
    pause
    exit /b 1
)

npx electron .
