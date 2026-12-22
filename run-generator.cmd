@echo off
title Claude Code - generator (EShop)
cd /d "%~dp0"
where claude >nul 2>nul || (echo Claude Code is not installed. See https://docs.claude.com/en/docs/claude-code & pause & exit /b 1)
echo Starting Claude Code with the generator task...
echo If asked, approve the playwright-test server and allow the tools.
echo.
claude "Read specs/generate-search.md and do exactly what it says."
pause
