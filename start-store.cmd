@echo off
title EShop store - keep this window open
cd /d "%~dp0"
echo Starting EShop... keep this window open while you use the store.
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"
node server.js
echo.
echo The store stopped. If you see an error above, send a screenshot of this window.
pause
