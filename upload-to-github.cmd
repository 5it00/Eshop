@echo off
title Upload EShop to GitHub
cd /d "%~dp0"
where git >nul 2>nul || (echo Git is not installed. Install it from https://git-scm.com and try again. & pause & exit /b 1)
echo Uploading EShop to https://github.com/5it00/Eshop ...
echo (The data folder with your database is NOT uploaded.)
echo.
if not exist .git git init
git config user.name "5it00"
git config user.email "93562028+5it00@users.noreply.github.com"
git add -A
git commit -m "EShop store: accounts, catalog, cart, cash-on-delivery checkout, admin panel, marketplace sellers"
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin https://github.com/5it00/Eshop.git
git push -u origin main
if errorlevel 1 (echo. & echo UPLOAD FAILED - send a screenshot of this window.) else (echo. & echo UPLOAD FINISHED - open https://github.com/5it00/Eshop)
pause
