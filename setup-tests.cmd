@echo off
title EShop - Playwright test setup
cd /d "%~dp0"
echo Setting up Playwright testing for EShop. This can take a few minutes...
echo.
if exist tests\seed.spec.ts copy /y tests\seed.spec.ts tests\seed.spec.ts.bak >nul
echo [1/3] Installing Playwright...
call npm install
if errorlevel 1 goto failed
echo [2/3] Installing the Chromium browser...
call npx playwright install chromium
if errorlevel 1 goto failed
echo [3/3] Creating the planner, generator and healer agents...
call npx playwright init-agents --loop=claude
if errorlevel 1 goto failed
if exist tests\seed.spec.ts.bak (copy /y tests\seed.spec.ts.bak tests\seed.spec.ts >nul & del tests\seed.spec.ts.bak)
echo.
echo SETUP FINISHED. Next: double-click open-claude-code
pause
exit /b 0
:failed
if exist tests\seed.spec.ts.bak (copy /y tests\seed.spec.ts.bak tests\seed.spec.ts >nul & del tests\seed.spec.ts.bak)
echo.
echo SETUP FAILED - send a screenshot of this window.
pause
