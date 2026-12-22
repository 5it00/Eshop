@echo off
title Claude Code - EShop
cd /d "%~dp0"
where claude >nul 2>nul || (echo Claude Code is not installed. See https://docs.claude.com/en/docs/claude-code & pause & exit /b 1)
echo Starting Claude Code in %CD% ...
echo When asked, approve the playwright-test server.
claude
pause
