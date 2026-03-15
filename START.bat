@echo off
echo.
echo  ___  __   ____       ___  ___  _  _  ____  __   __ _  __  __  __  _  _ 
echo ^|___^) ^|  ^| ^|         ^|___^) ^|  ^| ^|\/^| ^|___^| ^|\ ^| ^|  ^| ^|  ^| ^|\ ^| ^|--^' 
echo ^|^|  ^| ^|__^| ^|___      ^|__^| ^|__^| ^|  ^| ^|     ^| \^| ^|__^| ^|__^| ^| \^| ^|  \  
echo.
echo  [Setup ^& Start] A living Koi fish for your Windows desktop
echo.

REM Check Node.js
node --version > nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed.
  echo Please download and install Node.js from: https://nodejs.org
  echo Then run this script again.
  pause
  exit /b 1
)

echo [OK] Node.js found
echo.
echo Checking/Installing dependencies... (this may take a minute)
echo.

call npm install

if errorlevel 1 (
  echo.
  echo [ERROR] npm install failed. Check your internet connection and try again.
  pause
  exit /b 1
)

echo.
echo [OK] Dependencies ready!
echo.
echo Starting Koi Companion...
echo.
echo TIP: Use LAUNCH.bat for faster startup next time.
echo      Hover over the fish to see her vitals.
echo      Right-click the tray icon (bottom-right) for options.
echo.

npm start
